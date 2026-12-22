"""Typed request/response contracts shared by the FastAPI backend and the Next.js frontend."""
from __future__ import annotations

from typing import Any, Literal, Optional
from pydantic import BaseModel, Field

Objectives = dict[str, float]


class RepoAnalyzeRequest(BaseModel):
    url: str = Field(min_length=4, max_length=300)


class RepoAnalysis(BaseModel):
    ok: bool
    url: str
    name: Optional[str] = None
    description: Optional[str] = None
    language: Optional[str] = None
    default_branch: Optional[str] = None
    branches: list[str] = []
    latest_commit: Optional[dict] = None
    capabilities: dict = {}
    source: str = "demo"          # demo | github
    access: str = "public"        # demo | public | private-unsupported
    demo_key: Optional[str] = None
    error: Optional[dict] = None


class RunConfig(BaseModel):
    preset: Literal["quick", "overnight", "custom"] = "quick"
    duration_minutes: int = Field(default=6, ge=1, le=720)
    population_size: int = Field(default=10, ge=2, le=60)
    workers: int = Field(default=3, ge=1, le=16)
    max_generations: int = Field(default=10, ge=1, le=200)
    max_candidates: int = Field(default=60, ge=4, le=2000)
    cpu_budget_minutes: int = Field(default=60, ge=1, le=1440)
    mem_budget_mb: int = Field(default=2048, ge=128, le=65536)
    ai_budget_tokens: int = Field(default=0, ge=0, le=10_000_000)
    experiment_timeout_s: int = Field(default=60, ge=10, le=3600)
    targets: str = "auto"          # "auto" or comma-separated function names
    objectives: Objectives = {
        "time": 1.0, "memory": 1.0, "reliability": 0.6,
        "maintainability": 0.5, "scalability": 0.5,
    }
    require_formal_verification: bool = False
    reuse_memory: bool = True
    draft_pr: bool = True


class CreateRunRequest(BaseModel):
    repo_url: str
    branch: Optional[str] = None
    config: RunConfig = RunConfig()


class RunSummary(BaseModel):
    run_id: str
    repo_name: str
    repo_url: str
    branch: str
    status: str
    phase: str
    outcome: Optional[str]
    generation: int
    created_at: str
    started_at: Optional[str]
    finished_at: Optional[str]
    variants_verified: int = 0
    variants_rejected: int = 0


class RunControlRequest(BaseModel):
    action: Literal["start", "pause", "resume", "stop", "crash_test"]


class IntegrationStatus(BaseModel):
    name: str
    role: str
    status: Literal["ok", "degraded", "unavailable", "not_configured"]
    detail: str
    required_for: str = ""
