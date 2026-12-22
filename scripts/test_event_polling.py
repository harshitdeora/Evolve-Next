import asyncio
import json
import unittest
from unittest.mock import patch

from backend.evolve.api import stream_events


class EventPollingTests(unittest.TestCase):
    def test_json_poll_returns_only_current_events_without_waiting(self):
        event = {'id': 7, 'ts': 'now', 'agent': 'System', 'etype': 'ready', 'payload_json': '{}'}
        with patch('backend.evolve.api.db.get_run', return_value={'status': 'running'}), \
             patch('backend.evolve.api.db.events_after', return_value=[event]):
            response = asyncio.run(stream_events('run_test', after=6, format='json'))
        rows = [json.loads(line) for line in response.body.decode().splitlines()]
        self.assertEqual([(row['id'], row['type']) for row in rows], [(7, 'ready')])


if __name__ == '__main__':
    unittest.main()
