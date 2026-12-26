import tempfile
import unittest
from pathlib import Path
from caderno_monitor import cpu_temperature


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


if __name__ == '__main__':
    unittest.main()
