import json
import unittest
from unittest.mock import patch, Mock
from caderno_fcm_worker import notification_payload, run_alerts_once, ALERT_ELIGIBLE


class ResourceAlertsWorkerTests(unittest.TestCase):
    def test_payload_is_private_and_separate_from_group_messages(self):
        row={"token":"fake","recipient_id":"test-admin","alert_id":123,"metric":"cpu"}
        message=notification_payload(row)["message"]
        self.assertEqual(message["data"],{"kind":"admin-server-alert","recipientId":"test-admin","alertId":"123"})
        self.assertIn("90%",message["notification"]["body"])
        self.assertEqual(message["android"]["notification"]["visibility"],"PRIVATE")
        self.assertNotIn("groupId",message["data"])
        row={"token":"fake","recipient_id":"u","group_id":"g","message_seq":1}
        self.assertEqual(notification_payload(row)["message"]["data"]["kind"],"group-message")

    def test_revalidates_admin_and_session_before_sending(self):
        fcm=Mock()
        fcm.send.return_value="ok"
        row={"id":2,"installation":"00000000-0000-0000-0000-000000000001","recipient_id":"admin","alert_id":1,"metric":"ram","token":"fake"}
        with patch("caderno_fcm_worker.sql",side_effect=["","[1,2]","[]","",json.dumps([row]),""]) as sql:
            self.assertEqual(run_alerts_once(fcm),2)
        fcm.send.assert_called_once_with(row)
        self.assertIn("public.user_roles ur WHERE ur.user_id=o.recipient_id AND ur.role='admin'",ALERT_ELIGIBLE)
        self.assertIn("JOIN auth.sessions",ALERT_ELIGIBLE)
        self.assertIn("sent_at=now()",sql.call_args_list[-1].args[0])

    def test_failed_push_is_retried(self):
        fcm=Mock();fcm.send.return_value="retry"
        row={"id":2,"installation":"00000000-0000-0000-0000-000000000001","recipient_id":"admin","alert_id":1,"metric":"temperature","token":"fake"}
        with patch("caderno_fcm_worker.sql",side_effect=["","[2]",json.dumps([row]),""]) as sql:
            run_alerts_once(fcm)
        self.assertIn("next_attempt=now()+interval '60 seconds'",sql.call_args_list[-1].args[0])


if __name__=="__main__":
    unittest.main()
