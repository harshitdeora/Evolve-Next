import unittest
from unittest.mock import patch
from backend.evolve import repo_analysis

class RepositoryInputTests(unittest.TestCase):
    def test_untrusted_addresses_and_demo_paths_are_rejected(self):
        for url in ('demo:../backend', 'https://evil.example/github.com/user/repo', 'https://github.com/user/repo/extra', 'https://github.com/user/..'):
            with self.subTest(url=url):
                self.assertFalse(repo_analysis.analyze(url)['ok'])

    def test_private_repository_with_token_is_supported_for_analysis(self):
        with patch.object(repo_analysis, '_token', return_value='test'), patch.object(repo_analysis, '_gh', side_effect=[(200, {'private':True,'default_branch':'main'}), (200, [])]):
            result = repo_analysis.analyze('https://github.com/user/repo')
        self.assertEqual(result['access'], 'private')

if __name__ == '__main__':
    unittest.main()
