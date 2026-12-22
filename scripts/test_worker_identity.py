import unittest
from unittest.mock import patch

from backend.evolve.orchestrator import spawn_worker, start_run


class WorkerIdentityTests(unittest.TestCase):
    def test_untrusted_run_ids_are_rejected_before_process_creation(self):
        with patch('backend.evolve.orchestrator.subprocess.Popen') as popen:
            for run_id in ('--help', 'run_../../etc', 'run_1234', '', None):
                with self.subTest(run_id=run_id), self.assertRaises(ValueError):
                    spawn_worker(run_id)
            popen.assert_not_called()

    def test_start_failure_is_recorded_for_the_operator(self):
        with patch('backend.evolve.orchestrator.db.get_run', return_value={'status': 'created'}), \
             patch('backend.evolve.orchestrator.db.update_run') as update, \
             patch('backend.evolve.orchestrator.db.emit_event') as emit, \
             patch('backend.evolve.orchestrator.spawn_worker', side_effect=RuntimeError('missing node')):
            with self.assertRaises(RuntimeError):
                start_run('run_000000000001')
            update.assert_any_call('run_000000000001', status='failed', error='Could not start Omega worker')
            self.assertEqual(emit.call_args.args[1], 'System')
            self.assertEqual(emit.call_args.args[2], 'worker_start_failed')


if __name__ == '__main__':
    unittest.main()
