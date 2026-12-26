#!/usr/bin/env python3
"""One bounded, private host metrics sample per scheduled run. No PII or credentials in output."""
from pathlib import Path
import json, os, subprocess, time

def cpu_read():
    values=list(map(int,Path('/proc/stat').read_text().splitlines()[0].split()[1:9]))
    if len(values)!=8: raise ValueError('cpu')
    return sum(values), values[3]+values[4]

def read_millidegrees(path):
    """Kernel hwmon/thermal sensor readings are in millidegrees Celsius."""
    try:
        celsius = int(path.read_text().strip()) / 1000
        return round(celsius, 1) if -20 <= celsius <= 150 else None
    except (OSError, ValueError):
        return None


def cpu_temperature(hwmon_root=Path('/sys/class/hwmon'), thermal_root=Path('/sys/class/thermal')):
    """Highest actual CPU sensor reading, not ACPI ambient or disk temperature."""
    readings = []
    try:
        for monitor in hwmon_root.glob('hwmon*'):
            try:
                name = (monitor / 'name').read_text().strip()
            except OSError:
                continue
            if name not in ('coretemp', 'k10temp', 'zenpower', 'cpu_thermal'):
                continue
            for input_path in monitor.glob('temp*_input'):
                value = read_millidegrees(input_path)
                if value is None:
                    continue
                critical = read_millidegrees(input_path.with_name(input_path.name.replace('_input', '_crit')))
                if critical is not None and not 50 <= critical <= 150:
                    critical = None
                readings.append((value, critical))
        if not readings:
            # Only zones explicitly identified as CPU, not generic ACPI zones.
            for zone in thermal_root.glob('thermal_zone*'):
                try:
                    kind = (zone / 'type').read_text().strip()
                except OSError:
                    continue
                if kind in ('x86_pkg_temp', 'cpu-thermal', 'cpu_thermal', 'cpu-thermal-zone'):
                    value = read_millidegrees(zone / 'temp')
                    if value is not None:
                        readings.append((value, None))
    except OSError:
        pass
    return max(readings, key=lambda pair: pair[0]) if readings else (None, None)



def read_net_int(path):
    try:
        return int(path.read_text().strip())
    except (OSError, ValueError):
        return None


def default_interface(route_path):
    """IPv4 gateway with the lowest metric (Linux main routing table)."""
    try:
        routes = []
        for row in route_path.read_text().splitlines()[1:]:
            fields = row.split()
            if len(fields) >= 8 and fields[1] == '00000000' and fields[7] == '00000000' and int(fields[3], 16) & 3 == 3:
                routes.append((int(fields[6]), fields[0]))
        return min(routes)[1] if routes else None
    except (OSError, ValueError):
        return None


def network_snapshot(net_root=Path('/sys/class/net'), route_path=Path('/proc/net/route')):
    """Physical link and active default-route counters. No addresses or SSIDs stored."""
    active = default_interface(route_path)
    records = {}
    try:
        interfaces = list(net_root.iterdir())
    except OSError:
        interfaces = []
    for interface in interfaces:
        wifi = (interface/'wireless').is_dir() or (interface/'phy80211').exists()
        wired = not wifi and (interface/'device').exists() and read_net_int(interface/'type') == 1
        if not (wifi or wired):
            continue
        records[interface.name] = {
            'kind': 'wifi' if wifi else 'ethernet',
            'connected': read_net_int(interface/'carrier') == 1,
            'speed': read_net_int(interface/'speed') if wired else None,
            'rx': read_net_int(interface/'statistics/rx_bytes'),
            'tx': read_net_int(interface/'statistics/tx_bytes'),
        }
    current = records.get(active)
    primary = current['kind'] if current and current['connected'] else 'other' if active else 'none'
    speed = current.get('speed') if current and current['connected'] else None
    return {'primary': primary, 'ethernet_connected': any(v['kind']=='ethernet' and v['connected'] for v in records.values()),
            'wifi_connected': any(v['kind']=='wifi' and v['connected'] for v in records.values()),
            'link_mbps': speed if speed is not None and 0 < speed <= 1000000 else None,
            '_active': active, '_rx': current.get('rx') if current else None, '_tx': current.get('tx') if current else None}


def network_metrics(before, after, elapsed):
    """Rates over the existing CPU sample window; route changes/reset counters are unknown."""
    out = {k: v for k, v in after.items() if not k.startswith('_')}
    for name, key in (('rx_mbps','_rx'), ('tx_mbps','_tx')):
        a, b = before.get(key), after.get(key)
        out[name] = round((b-a)*8/elapsed/1_000_000, 3) if elapsed > 0 and before.get('_active') == after.get('_active') and before.get('primary') == after.get('primary') and after.get('primary') in ('ethernet','wifi') and a is not None and b is not None and b >= a >= 0 else None
    return out

def collect():
    before=network_snapshot()
    start=time.monotonic()
    t0,i0=cpu_read()
    time.sleep(1)
    t1,i1=cpu_read()
    after=network_snapshot()
    network=network_metrics(before,after,time.monotonic()-start)
    total=t1-t0
    cpu=max(0.0,min(100.0,100*(1-(i1-i0)/total))) if total>0 else 0.0
    m={k.rstrip(':'):int(v[0])*1024 for line in Path('/proc/meminfo').read_text().splitlines() if len((v:=line.split()[1:]))>=1 and (k:=line.split()[0]) in ('MemTotal:','MemAvailable:','SwapTotal:','SwapFree:')}
    disk=os.statvfs('/')
    dtotal=disk.f_blocks*disk.f_frsize
    dfree=disk.f_bavail*disk.f_frsize
    mem=m['MemTotal']; avail=m['MemAvailable']
    temp, critical = cpu_temperature()
    return {'cpu_percent':round(cpu,1),'logical_cpus':os.cpu_count(),
            'cpu_temp_c':temp,'cpu_temp_critical_c':critical,'network':network,
            'ram_total':mem,'ram_used':mem-avail,'ram_available':avail,
            'ram_percent':round(100*(mem-avail)/mem,1),
            'swap_total':m['SwapTotal'],'swap_used':m['SwapTotal']-m['SwapFree'],
            'disk_total':dtotal,'disk_available':dfree,'disk_used':dtotal-dfree,
            'disk_percent':round(100*(dtotal-dfree)/dtotal,1),
            'uptime_seconds':int(float(Path('/proc/uptime').read_text().split()[0])),
            'load_1':round(os.getloadavg()[0],2)}

def store_sample(host):
    # Host-only metrics JSON; single quoted SQL literal escaped, no externally supplied fields.
    value=json.dumps(host,allow_nan=False,separators=(',',':')).replace("'","''")
    sql="""BEGIN;
SET LOCAL statement_timeout = '12s';
WITH recent AS (
 SELECT user_id AS uid, answered_at AS at FROM public.user_answers WHERE answered_at >= now() - interval '24 hours'
 UNION ALL
 SELECT user_id, reviewed_at FROM public.flashcard_reviews WHERE reviewed_at >= now() - interval '24 hours'
 UNION ALL
 SELECT sender_id, created_at FROM public.study_group_messages WHERE created_at >= now() - interval '24 hours'
 UNION ALL
 SELECT id, last_sign_in_at FROM auth.users WHERE last_sign_in_at >= now() - interval '24 hours'
), members AS (
 SELECT id, created_at FROM auth.users WHERE deleted_at IS NULL AND NOT COALESCE(is_anonymous,false)
), active AS (
 SELECT count(DISTINCT r.uid) FILTER (WHERE r.at >= now() - interval '15 minutes') AS active_15m,
 count(DISTINCT r.uid) AS active_24h FROM recent r JOIN members m ON m.id=r.uid
), app AS (
 SELECT jsonb_build_object(
 'users_total',(SELECT count(*) FROM members),
 'users_new_24h',(SELECT count(*) FROM members WHERE created_at >= now() - interval '24 hours'),
 'active_15m',active_15m,'active_24h',active_24h,
 'questions', (SELECT count(*) FROM public.public_questions),
 'answers_24h',(SELECT count(*) FROM public.user_answers WHERE answered_at >= now() - interval '24 hours'),
 'reviews_24h',(SELECT count(*) FROM public.flashcard_reviews WHERE reviewed_at >= now() - interval '24 hours'),
 'messages_24h',(SELECT count(*) FROM public.study_group_messages WHERE created_at >= now() - interval '24 hours'),
 'db_bytes',pg_database_size(current_database()),
 'db_connections',(SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend' AND pid<>pg_backend_pid()),
 'db_max_connections',current_setting('max_connections')::int
 ) AS payload FROM active
)
INSERT INTO caderno_monitor_internal.samples(snapshot) SELECT '""" + value + """'::jsonb || app.payload FROM app;
DELETE FROM caderno_monitor_internal.samples WHERE captured_at < now() - interval '24 hours';
COMMIT;"""
    p=subprocess.run(['docker','exec','-i','supabase-db','psql','-XAtq','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1'],input=sql,text=True,capture_output=True,timeout=25)
    if p.returncode: raise RuntimeError('Database sample failed')

if __name__=='__main__':
    try: store_sample(collect())
    except Exception: print('Coleta de monitoramento indisponível; será repetida.',flush=True); raise SystemExit(1)
