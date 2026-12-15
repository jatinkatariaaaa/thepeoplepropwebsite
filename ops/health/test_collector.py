import datetime as dt
import json
import unittest
from unittest.mock import patch

import collector as c


class MonitorTests(unittest.TestCase):
    now = dt.datetime(2026, 12, 14, 12, 0, tzinfo=c.UTC)

    def line(self, seconds, cycles, errors=0, missing=None):
        timestamp = self.now - dt.timedelta(seconds=seconds)
        return timestamp.strftime("%Y-%m-%dT%H:%M:%S.001000000Z ") + json.dumps({
            "cycles": cycles, "fresh": 21, "errors": errors, "missing": missing or [],
        })

    def test_worker_logs(self):
        first = self.line(40, 20)
        for row, state in [
            (self.line(10, 35), "ok"), (self.line(10, 20), "critical"),
            (self.line(10, 35, 1), "critical"), (self.line(10, 35, 0, ["EURUSD"]), "critical"),
        ]:
            self.assertEqual(c.worker_health([first, "invalid", row], self.now)["state"], state)
        self.assertEqual(c.worker_health([first], self.now)["state"], "critical")
        self.assertEqual(c.worker_health([self.line(120, 10), self.line(80, 20)], self.now)["state"], "critical")

    def test_standby(self):
        for key, value, state in [("backup", ["XAUUSD"], "warning"), ("standbyMissing", None, "warning"),
                                  ("standbyMissing", ["EURUSD"], "warning"), ("standbyMissing", [], "ok")]:
            row = self.line(10, 35)[:-1] + ', "' + key + '": ' + json.dumps(value) + '}'
            self.assertEqual(c.standby_health([self.line(40, 20), row], self.now)["state"], state)
            self.assertEqual(c.worker_health([self.line(40, 20), row], self.now)["state"], "ok")

    def test_standby_off_does_not_mask_worker_failure(self):
        last = self.line(10, 20)[:-1] + ', "standbyMissing":null}'
        lines = [self.line(40, 20), last]
        self.assertEqual(c.worker_health(lines, self.now)["state"], "critical")
        self.assertEqual(c.standby_health(lines, self.now)["state"], "warning")

    def test_limits(self):
        self.assertEqual(c.usage("CPU", 89, 90)["state"], "ok")
        self.assertEqual(c.usage("Disk", 85, 85)["state"], "warning")

    def test_status(self):
        data = {"checkedAt": dt.datetime.now(c.UTC).isoformat(),
                "services": [{"key": "data", "state": "degraded", "latency": 2800}]}
        with patch.object(c, "fetch", return_value=(data, 5)):
            checks = c.services()
            self.assertEqual(checks["data"]["state"], "warning")
            self.assertEqual(checks["auth"]["state"], "critical")
            data["checkedAt"] = "2000-01-01T00:00:00.000Z"
            with self.assertRaises(ValueError):
                c.services()

    def test_terminal(self):
        body = {"service": "tpp-terminal", "ok": True, "priceFeed": "stale"}
        with patch.object(c, "fetch", return_value=(body, 5)):
            self.assertEqual(c.terminal()["state"], "critical")
            body["priceFeed"] = "live"
            self.assertEqual(c.terminal()["state"], "ok")


if __name__ == "__main__":
    unittest.main()
