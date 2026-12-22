"""Opt-in live recovery test against a local EVOLVE demo backend."""
import json
import os
import time
import unittest
import urllib.request


@unittest.skipUnless(os.environ.get('EVOLVE_TEST_OMEGA_URL'), 'Requires a local demo backend')
class OmegaRecoveryTest(unittest.TestCase):
    def request(self, path, data=None):
        base = os.environ['EVOLVE_TEST_OMEGA_URL'].rstrip('/')
        request = urllib.request.Request(base + '/api' + path,
            json.dumps(data).encode() if data is not None else None,
            {'Content-Type': 'application/json'})
        with urllib.request.urlopen(request, timeout=20) as response:
            return response.read().decode()

    def test_worker_crash_resumes_through_omega(self):
        data = {'repo_url': 'demo:dataforge', 'config': {
            'max_generations': 2, 'max_candidates': 8, 'duration_minutes': 2, 'workers': 1}}
        run_id = json.loads(self.request('/runs', data))['run_id']
        self.request('/runs/' + run_id + '/control', {'action': 'start'})
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            run = json.loads(self.request('/runs/' + run_id))
            if run['phase'] in ('baseline', 'evolution'):
                break
            time.sleep(.2)
        else:
            self.fail('Worker did not enter execution')
        self.request('/runs/' + run_id + '/control', {'action': 'crash_test'})
        deadline = time.monotonic() + 90
        while time.monotonic() < deadline:
            run = json.loads(self.request('/runs/' + run_id))
            if run['status'] in ('completed', 'failed', 'stopped'):
                break
            time.sleep(.5)
        self.assertEqual(run['status'], 'completed', run)
        content = self.request('/runs/' + run_id + '/events?format=json')
        events = [json.loads(line) for line in content.splitlines() if line.strip()]
        kinds = [event['type'] for event in events]
        self.assertIn('crash_simulated', kinds)
        self.assertIn('worker_recovering', kinds)
        self.assertIn('recovery', kinds)
        workers = [event for event in events if event['type'] == 'worker_started']
        self.assertGreaterEqual(len(workers), 2)
        self.assertTrue(all(event['payload'].get('omega_workflow') for event in workers))


if __name__ == '__main__':
    unittest.main()
