# dataforge

A small data-processing library used as the **authorized demonstration repository**
for EVOLVE. It contains realistic performance bottlenecks and a strict behavioral
test suite that defines correctness:

| Function | Bottleneck | Contract that must survive optimization |
| --- | --- | --- |
| `dedup_preserve_order` | O(n²) list membership checks | first-appearance order (e.g. `[5,2,5,1] → [5,2,1]`) |
| `fib` | exponential recursion | exact Fibonacci values |
| `two_sum` | O(n²) nested scan | **original-order indices**, first pair, no input mutation |
| `sum_to_n` | O(n) loop | 1..n sum incl. `n ≤ 0 → 0` |
| `is_prime` | trial division up to n | primality incl. `n < 2` |
| `word_frequency` | `list.count` in loop | full count dict, case-sensitive |
| `unique_words` | O(n²) dedup | first-appearance order |
| `moving_average` | `list.pop(0)` shifts | window averages, input not mutated |
| `string_concat` | per-step buffer copy (`"".join((s, p))`) | exact left-to-right concatenation |
| `matrix_multiply` | poor inner-loop locality | exact matrix product |
| `flatten` | new list per iteration | element order |
| `clamp`, `div_round_up` | trivial but Z3-modelable | boundary semantics |

Run the contract suite:

```bash
cd demo-repositories/dataforge
python3 -m pytest tests/ -q
```
