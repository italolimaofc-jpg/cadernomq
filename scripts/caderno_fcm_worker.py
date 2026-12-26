#!/usr/bin/env python3
# Worker local: nenhuma mensagem, nome de grupo, e-mail ou chave aparece nos logs.
import base64, hashlib, json, os, re, subprocess, tempfile, time
from urllib import request, parse, error
from pathlib import Path

ELIGIBLE = """
caderno_push_internal.outbox o
JOIN caderno_push_internal.devices d ON d.installation=o.installation AND d.user_id=o.recipient_id
JOIN auth.sessions s ON s.id=d.session_id AND s.user_id=d.user_id
JOIN public.study_group_members m ON m.group_id=o.group_id AND m.user_id=o.recipient_id
JOIN public.study_group_messages msg ON msg.group_id=o.group_id AND msg.seq=o.message_seq
WHERE m.active AND m.last_read<o.message_seq AND msg.sender_id<>o.recipient_id
AND (m.muted_until IS NULL OR m.muted_until<=now())
AND d.last_seen>now()-interval '60 days' AND (s.not_after IS NULL OR s.not_after>now())
AND o.created_at>now()-interval '15 minutes'
AND EXISTS(SELECT 1 FROM caderno_push_internal.settings WHERE singleton AND enabled)
"""

def sql(q):
    p=subprocess.run(["docker","exec","-i","supabase-db","psql","-XAtq","-U","supabase_admin","-d","postgres","-v","ON_ERROR_STOP=1"],input=q,text=True,capture_output=True,timeout=25)
    if p.returncode: raise RuntimeError("database unavailable")
    return p.stdout.strip()

def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")

class FCM:
    def __init__(self,path):
        p=Path(path)
        if p.stat().st_mode & 0o077: raise RuntimeError("credential must be private")
        self.key=json.loads(p.read_text(encoding="utf-8"))
        if self.key.get("type")!="service_account" or not re.fullmatch("[a-z0-9-]{4,63}",self.key.get("project_id","")):raise RuntimeError("invalid credential")
        self.access_token=None
        self.expires=0

    def token(self):
        now=int(time.time())
        if self.access_token and now<self.expires:return self.access_token
        claims={"iss":self.key["client_email"],"scope":"https://www.googleapis.com/auth/firebase.messaging","aud":"https://oauth2.googleapis.com/token","iat":now,"exp":now+3600}
        header={"alg":"RS256","typ":"JWT"}
        assertion=b64(json.dumps(header,separators=(",",":")).encode())+"."+b64(json.dumps(claims,separators=(",",":")).encode())
        with tempfile.NamedTemporaryFile(mode="w",encoding="utf-8") as key_file:
            key_file.write(self.key["private_key"]);key_file.flush()
            sig=subprocess.run(["openssl","dgst","-sha256","-sign",key_file.name],input=assertion.encode(),capture_output=True,check=True,timeout=10).stdout
        assertion+="."+b64(sig)
        data=parse.urlencode({"grant_type":"urn:ietf:params:oauth:grant-type:jwt-bearer","assertion":assertion}).encode()
        req=request.Request("https://oauth2.googleapis.com/token",data=data,headers={"Content-Type":"application/x-www-form-urlencoded"})
        with request.urlopen(req,timeout=15) as resp: result=json.load(resp)
        self.access_token=result["access_token"];self.expires=now+min(3300,int(result.get("expires_in",3600))-60)
        return self.access_token

    def send(self,row):
        payload=notification_payload(row)
        req=request.Request("https://fcm.googleapis.com/v1/projects/"+self.key["project_id"]+"/messages:send",data=json.dumps(payload).encode(),headers={"Authorization":"Bearer "+self.token(),"Content-Type":"application/json"})
        try:
            with request.urlopen(req,timeout=15) as resp:return "ok" if resp.status==200 else "retry"
        except error.HTTPError as exc:
            if exc.code==404:
                try:
                    body=json.loads(exc.read(8192)); details=body.get("error",{}).get("details",[])
                    if any(x.get("errorCode")=="UNREGISTERED" for x in details if isinstance(x,dict)):return "unregistered"
                except Exception:pass
            if exc.code in (401,403): self.expires=0
            return "retry"
        except (OSError,TimeoutError):return "retry"

def run_once(fcm):
    sql("DELETE FROM caderno_push_internal.outbox WHERE created_at<=now()-interval '15 minutes' OR attempts>=5;")
    ids=json.loads(sql("WITH c AS (SELECT o.id FROM "+ELIGIBLE+" AND o.next_attempt<=now() AND o.attempts<5 ORDER BY o.id LIMIT 15 FOR UPDATE OF o SKIP LOCKED), claimed AS (UPDATE caderno_push_internal.outbox o SET attempts=attempts+1,next_attempt=now()+interval '90 seconds' FROM c WHERE o.id=c.id RETURNING o.id) SELECT coalesce(jsonb_agg(id),'[]'::jsonb) FROM claimed;"))
    for raw in ids:
        id=int(raw)
        # Revalidate access, read state, mute and session immediately before send.
        result=sql("SELECT coalesce(jsonb_agg(jsonb_build_object('id',o.id,'installation',o.installation,'recipient_id',o.recipient_id,'group_id',o.group_id,'message_seq',o.message_seq,'token',d.token)),'[]'::jsonb) FROM "+ELIGIBLE+" AND o.id="+str(id)+";")
        rows=json.loads(result)
        if not rows: sql("DELETE FROM caderno_push_internal.outbox WHERE id="+str(id)+";");continue
        row=rows[0];status=fcm.send(row)
        if status=="unregistered":
            installation=row["installation"]
            if not re.fullmatch("[0-9a-f-]{36}",installation):raise RuntimeError("invalid installation")
            fingerprint=hashlib.md5(row["token"].encode()).hexdigest()
            sql("DELETE FROM caderno_push_internal.devices WHERE installation='"+installation+"'::uuid AND md5(token)='"+fingerprint+"';")
        elif status=="ok":sql("DELETE FROM caderno_push_internal.outbox WHERE id="+str(id)+";")
        else:sql("UPDATE caderno_push_internal.outbox SET next_attempt=now()+interval '60 seconds' WHERE id="+str(id)+";")
    return len(ids)

# Administrative resource incidents use a separate outbox and re-check
# current administrator status, account, token and session on every attempt.
ALERT_ELIGIBLE = """
caderno_monitor_internal.alert_deliveries o
JOIN caderno_monitor_internal.alerts a ON a.id=o.alert_id
JOIN caderno_push_internal.devices d ON d.installation=o.installation AND d.user_id=o.recipient_id
JOIN auth.sessions s ON s.id=d.session_id AND s.user_id=d.user_id
JOIN auth.users u ON u.id=d.user_id
WHERE o.sent_at IS NULL AND u.deleted_at IS NULL AND NOT coalesce(u.is_anonymous,false)
AND EXISTS(SELECT 1 FROM public.user_roles ur WHERE ur.user_id=o.recipient_id AND ur.role='admin'::public.app_role)
AND d.last_seen>now()-interval '60 days' AND (s.not_after IS NULL OR s.not_after>now())
AND o.created_at>now()-interval '15 minutes'
AND EXISTS(SELECT 1 FROM caderno_push_internal.settings WHERE singleton AND enabled)
"""

def notification_payload(row):
    if "alert_id" in row:
        # The real value and history remain available exclusively in the admin
        # panel. Existing Android releases already display generic push messages.
        notices = {
            "cpu": "A CPU do servidor atingiu 90%. Veja o monitoramento.",
            "ram": "A RAM do servidor atingiu 90%. Veja o monitoramento.",
            "temperature": "A CPU do servidor atingiu 85 °C. Veja o monitoramento.",
        }
        metric = row["metric"]
        return {"message":{"token":row["token"],"notification":{"title":"Caderno · Aviso administrativo","body":notices[metric]},
            "data":{"kind":"admin-server-alert","recipientId":str(row["recipient_id"]),"alertId":str(row["alert_id"])},
            "android":{"priority":"HIGH","ttl":"600s","notification":{"channel_id":"mensagens-grupo","sound":"default","visibility":"PRIVATE","tag":"caderno-server-alert-"+str(row["alert_id"])}}}}
    return {"message":{"token":row["token"],"notification":{"title":"Caderno","body":"Você recebeu uma nova mensagem em um grupo de estudo."},
            "data":{"kind":"group-message","recipientId":str(row["recipient_id"]),"groupId":str(row["group_id"]),"messageId":str(row["message_seq"])},
            "android":{"priority":"HIGH","ttl":"600s","notification":{"channel_id":"mensagens-grupo","sound":"default","visibility":"PRIVATE","tag":"caderno-group-"+row["group_id"]}}}}

def run_alerts_once(fcm):
    # Bound retries and expire pending deliveries; the incident stays visible in
    # the monitoring history even without a device or with delivery unavailable.
    sql("DELETE FROM caderno_monitor_internal.alert_deliveries WHERE sent_at IS NULL AND (created_at<=now()-interval '15 minutes' OR attempts>=5);")
    ids=json.loads(sql("WITH c AS (SELECT o.id FROM "+ALERT_ELIGIBLE+" AND o.next_attempt<=now() AND o.attempts<5 ORDER BY o.id LIMIT 10 FOR UPDATE OF o SKIP LOCKED), claimed AS (UPDATE caderno_monitor_internal.alert_deliveries o SET attempts=attempts+1,next_attempt=now()+interval '90 seconds' FROM c WHERE o.id=c.id RETURNING o.id) SELECT coalesce(jsonb_agg(id),'[]'::jsonb) FROM claimed;"))
    for raw in ids:
        id=int(raw)
        rows=json.loads(sql("SELECT coalesce(jsonb_agg(jsonb_build_object('id',o.id,'installation',o.installation,'recipient_id',o.recipient_id,'alert_id',a.id,'metric',a.metric,'token',d.token)),'[]'::jsonb) FROM "+ALERT_ELIGIBLE+" AND o.id="+str(id)+";"))
        if not rows:
            sql("DELETE FROM caderno_monitor_internal.alert_deliveries WHERE id="+str(id)+";")
            continue
        row=rows[0]
        status=fcm.send(row)
        if status=="unregistered":
            installation=row["installation"]
            if not re.fullmatch("[0-9a-f-]{36}",installation):raise RuntimeError("invalid installation")
            fingerprint=hashlib.md5(row["token"].encode()).hexdigest()
            sql("DELETE FROM caderno_push_internal.devices WHERE installation='"+installation+"'::uuid AND md5(token)='"+fingerprint+"';")
        elif status=="ok":
            sql("UPDATE caderno_monitor_internal.alert_deliveries SET sent_at=now() WHERE id="+str(id)+";")
        else:
            sql("UPDATE caderno_monitor_internal.alert_deliveries SET next_attempt=now()+interval '60 seconds' WHERE id="+str(id)+";")
    return len(ids)


def main():
    fcm=FCM(os.environ["CADERNO_FCM_KEY_FILE"])
    while True:
        try:
            n=run_once(fcm)
            if n:print("Notificações processadas: "+str(n),flush=True)
        except Exception:print("Envio temporariamente indisponível; nova tentativa em 20s.",flush=True);time.sleep(20)
        try:
            n=run_alerts_once(fcm)
            if n:print("Avisos administrativos processados: "+str(n),flush=True)
        except Exception:print("Avisos temporariamente indisponíveis.",flush=True)
        time.sleep(7)
if __name__=="__main__":main()
