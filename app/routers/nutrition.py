from datetime import date, timedelta

from fastapi import APIRouter, HTTPException
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.features import ProfileInput
from app.models import FoodLog, NutritionProfile
from app.routers.auth import CurrentUser, Database
from app.routers.food_logs import nutrition_sum
from app.schemas import DailyNutrition

router = APIRouter(tags=["nutrition"])


@router.get("/profile")
def profile(user: CurrentUser, db: Database) -> ProfileInput | None:
    row = db.get(NutritionProfile, user.id)
    return ProfileInput.model_validate(row.settings) if row else None


@router.put("/profile")
def save_profile(body: ProfileInput, user: CurrentUser, db: Database) -> ProfileInput:
    values = body.model_dump(mode="json")
    db.execute(
        insert(NutritionProfile).values(user_id=user.id, settings=values).on_conflict_do_update(
            index_elements=[NutritionProfile.user_id], set_={"settings": values},
        )
    )
    db.commit()
    return body


@router.get("/nutrition/weekly")
def weekly(end: date, user: CurrentUser, db: Database) -> list[DailyNutrition]:
    if end < date.min + timedelta(days=6):
        raise HTTPException(422, "Choose a date with six preceding days.")
    days = [end - timedelta(days=offset) for offset in range(6, -1, -1)]
    rows = db.execute(
        select(FoodLog.log_date, *nutrition_sum()).where(
            FoodLog.user_id == user.id, FoodLog.log_date.between(days[0], end),
        ).group_by(FoodLog.log_date)
    ).mappings()
    logged = {row["log_date"]: DailyNutrition(**row) for row in rows}
    return [logged.get(day, DailyNutrition(log_date=day, calories=0, protein=0, carbs=0, fat=0)) for day in days]
