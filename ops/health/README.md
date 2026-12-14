# Infrastructure Health

The Oracle host timer samples at second 25. The database cron evaluates at the next minute boundary. Health history consists of incidents and a single latest sample. There is no tick or account history in these tables. Only the server renders the health page after verifying the super admin role. The existing shared admin bell receives short system alerts.

## Install and check

1. Check the fixed project and domains in collector.py. Run `python3 -B test_collector.py`. Run the collector without arguments on the host for a read-only check. Install only reviewed, root-owned files. The collector requires the Docker socket and uses the worker container's existing database credential in memory. Never grant socket access to the web application.
2. Apply the infrastructure_monitor migration with the collector ready to start. The database reports a missing sample when the first scheduled evaluation has no input.
3. From this directory on the host run

```sh
sudo install -d -m 0755 /usr/local/lib/tpp-health
sudo install -m 0644 collector.py /usr/local/lib/tpp-health/collector.py
sudo install -m 0644 tpp-health.service tpp-health.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start tpp-health.service
sudo systemctl enable --now tpp-health.timer
sudo systemctl list-timers tpp-health.timer
```

4. Check `public.infrastructure_health` and recent `cron.job_run_details` for advancing timestamps. The transaction test in test_transitions.sql expects two synthetic alerts (open and recovered), a single missing heartbeat alert and no persistent changes. Use staging for repeated drills.
5. Check /admin/infrastructure-health with a super admin. Inspect individual services before intervening. A stalled risk engine can affect crypto even when FX is closed. FX uses the terminal's Friday 22 UTC to Sunday 22 UTC break. XAU also pauses at 22 UTC for an hour. The schedule does not infer exchange holidays. A health check measures availability and quote age, not execution quality. Confirm worker cutoff notices with the host timer.

## Rollback

Revert the website change. Pause the database job with `select cron.unschedule('tpp-infrastructure-health');` before stopping the collector with `sudo systemctl disable --now tpp-health.timer`. Keep incident history for investigation. To restart, schedule the last statement in the migration and start the timer again. The risk worker, its cutoff and trading settings are independent. Pause any separate chat alert schedule if retiring the monitor.
