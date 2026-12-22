"""Behavioral contract for analytics, streams, matrix, math_utils, lists."""
import pytest

from dataforge.analytics import unique_words, word_frequency
from dataforge.lists import flatten
from dataforge.matrix import matrix_multiply
from dataforge.math_utils import clamp, div_round_up
from dataforge.streams import moving_average, string_concat


class TestWordFrequency:
    def test_counts(self):
        assert word_frequency("a b a c b a") == {"a": 3, "b": 2, "c": 1}

    def test_empty(self):
        assert word_frequency("") == {}

    def test_single(self):
        assert word_frequency("hello") == {"hello": 1}

    def test_repeated_whitespace(self):
        assert word_frequency("a  a") == {"a": 2}

    def test_case_sensitive(self):
        assert word_frequency("A a") == {"A": 1, "a": 1}


class TestUniqueWords:
    def test_order_preserved(self):
        assert unique_words("b a b c a") == ["b", "a", "c"]

    def test_empty(self):
        assert unique_words("") == []


class TestMovingAverage:
    def test_basic(self):
        assert moving_average([1, 2, 3, 4], 2) == [1.5, 2.5, 3.5]

    def test_window_equal_length(self):
        assert moving_average([2, 4, 6], 3) == [4.0]

    def test_window_too_big(self):
        assert moving_average([1, 2], 5) == []

    def test_k_zero(self):
        assert moving_average([1, 2], 0) == []

    def test_empty(self):
        assert moving_average([], 1) == []

    def test_input_not_mutated(self):
        xs = [1, 2, 3, 4]
        moving_average(xs, 2)
        assert xs == [1, 2, 3, 4]


class TestStringConcat:
    def test_basic(self):
        assert string_concat(["a", "b", "c"]) == "abc"

    def test_empty(self):
        assert string_concat([]) == ""

    def test_empty_strings(self):
        assert string_concat(["", "x", ""]) == "x"


class TestMatrixMultiply:
    def test_identity(self):
        a = [[1, 0], [0, 1]]
        assert matrix_multiply(a, a) == a

    def test_known_product(self):
        a = [[1, 2], [3, 4]]
        b = [[5, 6], [7, 8]]
        assert matrix_multiply(a, b) == [[19, 22], [43, 50]]

    def test_3x3(self):
        a = [[1, 2, 3], [4, 5, 6], [7, 8, 9]]
        b = [[9, 8, 7], [6, 5, 4], [3, 2, 1]]
        expected = [[30, 24, 18], [84, 69, 54], [138, 114, 90]]
        assert matrix_multiply(a, b) == expected


class TestMathUtils:
    def test_clamp_below(self):
        assert clamp(-5, 0, 10) == 0

    def test_clamp_above(self):
        assert clamp(99, 0, 10) == 10

    def test_clamp_inside(self):
        assert clamp(5, 0, 10) == 5

    def test_clamp_boundaries(self):
        assert clamp(0, 0, 10) == 0
        assert clamp(10, 0, 10) == 10

    def test_div_round_up_exact(self):
        assert div_round_up(10, 5) == 2

    def test_div_round_up_remainder(self):
        assert div_round_up(11, 5) == 3

    def test_div_round_up_small(self):
        assert div_round_up(1, 3) == 1

    def test_div_round_up_zero(self):
        assert div_round_up(0, 5) == 0


class TestFlatten:
    def test_basic(self):
        assert flatten([[1, 2], [3], [4, 5]]) == [1, 2, 3, 4, 5]

    def test_empty_sublists(self):
        assert flatten([[], [], []]) == []

    def test_empty_input(self):
        assert flatten([]) == []

    def test_order(self):
        assert flatten([[9, 8], [7]]) == [9, 8, 7]
