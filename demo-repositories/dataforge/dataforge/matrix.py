"""Dense matrix operations (naive implementations)."""


def matrix_multiply(a, b):
    """Naive triple-loop product of two square matrices. O(n^3) with poor
    inner-loop locality. Contract: standard matrix product."""
    n = len(a)
    m = len(b[0])
    result = [[0] * m for _ in range(n)]
    for i in range(n):
        for j in range(m):
            total = 0
            for k in range(len(b)):
                total += a[i][k] * b[k][j]
            result[i][j] = total
    return result
