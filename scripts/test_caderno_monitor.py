import tempfile
import unittest
from pathlib import Path
from caderno_monitor import cpu_temperature, network_snapshot, network_metrics


class CpuTemperatureTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.hwmon = self.root / 'hwmon'
        self.thermal = self.root / 'thermal'
        self.hwmon.mkdir()
        self.thermal.mkdir()

    def tearDown(self):
        self.tmp.cleanup()

    def sensor(self, folder, files):
        folder.mkdir()
        for name, contents in files.items():
            (folder / name).write_text(contents)

    def test_highest_cpu_sensor_and_critical(self):
        self.sensor(self.hwmon/'hwmon0', {'name':'acpitz', 'temp1_input':'99000'})
        self.sensor(self.hwmon/'hwmon1', {
            'name':'coretemp','temp1_input':'57000','temp1_crit':'105000',
            'temp2_input':'58250','temp2_crit':'105000','temp3_input':'broken',
        })
        self.assertEqual(cpu_temperature(self.hwmon, self.thermal), (58.2, 105.0))

    def test_thermal_fallback_is_cpu_specific(self):
        self.sensor(self.thermal/'thermal_zone0', {'type':'acpitz','temp':'95000'})
        self.sensor(self.thermal/'thermal_zone1', {'type':'x86_pkg_temp','temp':'61000'})
        self.assertEqual(cpu_temperature(self.hwmon, self.thermal), (61.0, None))

    def test_unavailable_and_invalid(self):
        self.sensor(self.hwmon/'hwmon0', {'name':'coretemp','temp1_input':'999000','temp2_input':'invalid'})
        self.sensor(self.thermal/'thermal_zone0', {'type':'acpitz','temp':'30000'})
        self.assertEqual(cpu_temperature(self.hwmon, self.thermal), (None, None))

    def test_critical_missing_does_not_hide_valid_cpu_reading(self):
        self.sensor(self.hwmon/'hwmon0', {'name':'coretemp','temp1_input':'71000','temp1_crit':'0'})
        self.assertEqual(cpu_temperature(self.hwmon, self.thermal), (71.0, None))


class NetworkTests(unittest.TestCase):
    def test_ethernet_priority_wifi_reserve_and_rates(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            net=root/'net'
            net.mkdir()
            for name, kind, speed in [('eth0','device','1000'),('wlan0','wireless','-1')]:
                p=net/name
                p.mkdir(); (p/kind).mkdir(); (p/'statistics').mkdir()
                for k,v in {'carrier':'1','type':'1','speed':speed,'statistics/rx_bytes':'1000','statistics/tx_bytes':'2000'}.items():
                    (p/k).write_text(v)
            route=root/'route'
            route.write_text('Iface Destination Gateway Flags RefCnt Use Metric Mask\nwlan0 00000000 0100A8C0 0003 0 0 600 00000000\neth0 00000000 0100A8C0 0003 0 0 100 00000000\n')
            old=network_snapshot(net,route)
            self.assertEqual(old['primary'],'ethernet')
            self.assertEqual(old['link_mbps'],1000)
            self.assertTrue(old['wifi_connected'])
            (net/'eth0/statistics/rx_bytes').write_text('1001000')
            (net/'eth0/statistics/tx_bytes').write_text('252000')
            new=network_metrics(old,network_snapshot(net,route),1)
            self.assertEqual(new['rx_mbps'],8)
            self.assertEqual(new['tx_mbps'],2)
            self.assertNotIn('_active',new)
            (net/'eth0/carrier').write_text('0')
            route.write_text('Iface Destination Gateway Flags RefCnt Use Metric Mask\nwlan0 00000000 0100A8C0 0003 0 0 600 00000000\n')
            fallback=network_metrics(old,network_snapshot(net,route),1)
            self.assertEqual(fallback['primary'],'wifi')
            self.assertFalse(fallback['ethernet_connected'])
            self.assertIsNone(fallback['link_mbps'])
            self.assertIsNone(fallback['rx_mbps'])

    def test_missing_data_and_counter_reset_never_fake_zero(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            sample=network_snapshot(root/'missing',root/'routes')
            self.assertEqual(sample['primary'],'none')
            self.assertIsNone(network_metrics(sample,sample,1)['rx_mbps'])
        old={'primary':'ethernet','_active':'eth0','_rx':100,'_tx':100}
        new={'primary':'ethernet','_active':'eth0','_rx':3,'_tx':100}
        self.assertIsNone(network_metrics(old,new,1)['rx_mbps'])
        self.assertEqual(network_metrics(old,new,1)['tx_mbps'],0)

if __name__ == '__main__':
    unittest.main()
