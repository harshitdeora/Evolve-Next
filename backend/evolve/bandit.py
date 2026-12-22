"""Strategist — UCB1 multi-armed bandit over mutation strategies.

Rewards come ONLY from verified, benchmarked outcomes (never from optimistic
guesses). Statistics persist in the `strategies` table across night shifts, so
the allocation policy improves experientially — persistent experiential
learning, not model retraining.

The bandit can never modify correctness policies, authorisation checks or
security controls; it only chooses which optimisation strategy to try next.
"""
from __future__ import annotations

import math


def ucb1(stats: dict[str, dict], exploration: float = 1.2) -> tuple[str, dict[str, float]]:
    """Pick the strategy with the highest UCB score.

    stats: {strategy_key: {plays, reward_sum}} for the repo (may include
    priors from previous runs). Returns (chosen_key, scores).
    """
    scores: dict[str, float] = {}
    total_plays = sum(max(s.get("plays", 0), 0) for s in stats.values())
    for key, s in stats.items():
        plays = max(s.get("plays", 0), 0)
        reward = s.get("reward_sum", 0.0)
        if plays == 0:
            scores[key] = float("inf")  # each strategy must be tried at least once
            continue
        exploit = reward / plays
        explore = exploration * math.sqrt(max(total_plays, 1) / plays)
        scores[key] = exploit + explore
    if not scores:
        return "", scores
    # deterministic tie-breaking by key for reproducibility
    best = max(sorted(scores.items()), key=lambda kv: kv[1])
    return best[0], scores


def update(stats: dict, key: str, reward: float) -> dict:
    """Fold a new verified outcome into the stats dict (mutates + returns)."""
    s = stats.setdefault(key, {"plays": 0, "wins": 0, "losses": 0, "reward_sum": 0.0})
    s["plays"] = s.get("plays", 0) + 1
    if reward > 0:
        s["wins"] = s.get("wins", 0) + 1
    else:
        s["losses"] = s.get("losses", 0) + 1
    s["reward_sum"] = s.get("reward_sum", 0.0) + reward
    return s


def reward_for(base_ms: float, cand_ms: float, mem_gain: float = 0.0,
               valid: bool = True) -> float:
    """Reward in [0, 1]: normalised verified improvement.

    Negative rewards for invalid candidates so the bandit learns to avoid
    strategies that produce plausible-but-wrong code.
    """
    if not valid:
        return -0.25
    if base_ms <= 0:
        return 0.0
    speedup = max(0.0, (base_ms - cand_ms) / base_ms)     # 0..1 (can exceed -> clipped)
    return round(min(speedup * 0.85 + max(0.0, mem_gain) * 0.15, 1.0), 4)
