from datetime import date
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Response
from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert

from app.models import FoodLog
from app.routers.auth import CurrentUser, Database
from app.schemas import FoodDay, FoodEntry, FoodPage, NutritionTotals, SavedFood

router = APIRouter(prefix="/food-logs", tags=["food logs"])

SAMPLE_FOODS = (
    dict(sample_key="oats", name="Sample · Berry oats", serving="1 bowl", calories=390, protein=16, carbs=55, fat=12),
    dict(sample_key="salad", name="Sample · Chickpea salad", serving="1 plate", calories=510, protein=20, carbs=58, fat=22),
    dict(sample_key="yogurt", name="Sample · Greek yogurt", serving="170 g", calories=110, protein=17, carbs=8, fat=1),
)


def nutrition_sum():
    return (
        func.coalesce(func.sum(FoodLog.calories), 0).label("calories"),
        func.coalesce(func.sum(FoodLog.protein), 0).label("protein"),
        func.coalesce(func.sum(FoodLog.carbs), 0).label("carbs"),
        func.coalesce(func.sum(FoodLog.fat), 0).label("fat"),
    )


@router.get("")
def list_food(
    log_date: date,
    user: CurrentUser,
    db: Database,
    offset: Annotated[int, Query(ge=0, le=1_000_000)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
) -> FoodPage:
    filters = (FoodLog.user_id == user.id, FoodLog.log_date == log_date)
    rows = db.scalars(select(FoodLog).where(*filters).order_by(FoodLog.id.desc()).offset(offset).limit(limit + 1)).all()
    totals = db.execute(select(*nutrition_sum()).where(*filters)).one()
    return FoodPage(
        items=[SavedFood.model_validate(row) for row in rows[:limit]],
        next_offset=offset + limit if len(rows) > limit else None,
        totals=NutritionTotals(**totals._mapping),
    )


@router.post("", status_code=201)
def add_food(body: FoodEntry, user: CurrentUser, db: Database) -> SavedFood:
    item = FoodLog(**body.model_dump(), user_id=user.id)
    db.add(item)
    db.flush()
    result = SavedFood.model_validate(item)
    db.commit()
    return result


@router.post("/sample")
def add_sample(body: FoodDay, user: CurrentUser, db: Database) -> dict[str, int]:
    rows = [dict(food, user_id=user.id, log_date=body.log_date) for food in SAMPLE_FOODS]
    added = db.scalars(
        insert(FoodLog).values(rows).on_conflict_do_nothing(constraint="uq_food_logs_sample").returning(FoodLog.id)
    ).all()
    db.commit()
    return {"added": len(added)}


@router.delete("/{entry_id}", status_code=204)
def remove_food(entry_id: int, user: CurrentUser, db: Database) -> Response:
    result = db.execute(delete(FoodLog).where(FoodLog.id == entry_id, FoodLog.user_id == user.id).returning(FoodLog.id))
    if result.scalar_one_or_none() is None:
        raise HTTPException(404, "Food entry not found.")
    db.commit()
    return Response(status_code=204)


@router.put("/{entry_id}")
def edit_food(entry_id: int, body: FoodEntry, user: CurrentUser, db: Database) -> SavedFood:
    item = db.scalar(
        update(FoodLog).where(FoodLog.id == entry_id, FoodLog.user_id == user.id)
        .values(**body.model_dump(), sample_key=None).returning(FoodLog)
    )
    if item is None:
        raise HTTPException(404, "Food entry not found.")
    result = SavedFood.model_validate(item)
    db.commit()
    return result
