"""Behavioral contract for dedup_preserve_order — ORDER IS REQUIREMENT #1.

These tests are the protected reference suite. EVOLVE candidates are not
allowed to modify them, and the Adversary uses them (plus generated cases)
to reject incorrect "optimizations" — e.g. sorted(set(x)) reorders output.
"""
import pytest

from dataforge.dedup import dedup_preserve_order


class TestDedupPreserveOrder:
    def test_spec_example_order_matters(self):
        # The canonical immune-system example: [5, 2, 5, 1] -> [5, 2, 1]
        assert dedup_preserve_order([5, 2, 5, 1]) == [5, 2, 1]

    def test_all_duplicates(self):
        assert dedup_preserve_order([7, 7, 7, 7]) == [7]

    def test_no_duplicates(self):
        assert dedup_preserve_order([3, 1, 2]) == [3, 1, 2]

    def test_empty(self):
        assert dedup_preserve_order([]) == []

    def test_single(self):
        assert dedup_preserve_order([9]) == [9]

    def test_strings(self):
        assert dedup_preserve_order(["b", "a", "b", "c"]) == ["b", "a", "c"]

    def test_negative_and_mixed(self):
        assert dedup_preserve_order([0, -1, 0, -1, 2]) == [0, -1, 2]

    def test_first_appearance_order(self):
        assert dedup_preserve_order([4, 4, 1, 1, 4]) == [4, 1]

    def test_tuple_elements(self):
        assert dedup_preserve_order([(1, 2), (3,), (1, 2)]) == [(1, 2), (3,)]
