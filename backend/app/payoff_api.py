from fastapi import APIRouter, HTTPException
from .expiry_lab import Scenario, analyze

router = APIRouter()


@router.post("/api/research/expiry-payoff")
def expiry_scenario(scenario: Scenario):
    try:
        return analyze(scenario)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
