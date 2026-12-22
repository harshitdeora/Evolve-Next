"""Text analytics with quadratic surprises."""


def word_frequency(text):
    """Count occurrences of each whitespace-separated word.

    Uses list.count inside a loop: O(n^2) in the number of words.
    Contract: returns a dict mapping every distinct word to its count.
    """
    words = text.split()
    freq = {}
    for w in words:
        freq[w] = words.count(w)
    return freq


def unique_words(text):
    """Distinct words in first-appearance order (order is contractual)."""
    words = text.split()
    unique = []
    for w in words:
        if w not in unique:
            unique.append(w)
    return unique
