from decimal import Decimal

from fastapi import APIRouter, HTTPException
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.core.gemini import MODEL, generate_plan
from app.features import MealPlan, PlanRequest, SavedPlan, ShoppingItem, ShoppingUpdate
from app.models import ShoppingCheck, StoredPlan
from app.routers.auth import CurrentUser, Database
from app.schemas import NutritionTotals

router = APIRouter(prefix="/meal-plans", tags=["meal planning"])


def present(row: StoredPlan, checks: dict[int, bool]) -> SavedPlan:
    plan = MealPlan.model_validate(row.content["plan"])
    grouped = {}
    for meal in plan.meals:
        for ingredient in meal.ingredients:
            key = (" ".join(ingredient.name.casefold().split()), ingredient.unit)
            name, quantity = grouped.get(key, (ingredient.name, Decimal(0)))
            grouped[key] = name, quantity + Decimal(str(ingredient.quantity))

    shopping = [
        ShoppingItem(id=index, name=name, quantity=float(quantity), unit=key[1], checked=checks.get(index, False))
        for index, (key, (name, quantity)) in enumerate(sorted(grouped.items()))
    ]
    return SavedPlan(
        id=row.id, meals=plan.meals, model=row.content["model"], generated_at=row.generated_at,
        totals=NutritionTotals(**{
            field: sum(getattr(meal, field) for meal in plan.meals)
            for field in NutritionTotals.model_fields
        }),
        shopping=shopping,
    )


@router.get("/latest")
def latest_plan(user: CurrentUser, db: Database) -> SavedPlan | None:
    row = db.scalar(select(StoredPlan).where(StoredPlan.user_id == user.id).order_by(StoredPlan.id.desc()).limit(1))
    if row is None:
        return None
    checks = dict(db.execute(
        select(ShoppingCheck.item_id, ShoppingCheck.checked).where(ShoppingCheck.plan_id == row.id)
    ).tuples().all())
    return present(row, checks)


@router.post("", status_code=201)
def create_plan(body: PlanRequest, user: CurrentUser, db: Database) -> SavedPlan:
    user_id = user.id
    db.rollback()
    plan = generate_plan(body)
    row = StoredPlan(user_id=user_id, content={"model": MODEL, "plan": plan.model_dump(mode="json")})
    db.add(row)
    db.flush()
    result = present(row, {})
    db.commit()
    return result


@router.put("/{plan_id}/shopping/{item_id}")
def update_shopping(plan_id: int, item_id: int, body: ShoppingUpdate, user: CurrentUser, db: Database) -> ShoppingItem:
    row = db.scalar(select(StoredPlan).where(StoredPlan.id == plan_id, StoredPlan.user_id == user.id))
    if row is None:
        raise HTTPException(404, "Meal plan not found.")
    shopping = present(row, {}).shopping
    if not 0 <= item_id < len(shopping):
        raise HTTPException(404, "Shopping item not found.")
    db.execute(
        insert(ShoppingCheck).values(plan_id=plan_id, item_id=item_id, checked=body.checked)
        .on_conflict_do_update(
            index_elements=[ShoppingCheck.plan_id, ShoppingCheck.item_id], set_={"checked": body.checked},
        )
    )
    db.commit()
    shopping[item_id].checked = body.checked
    return shopping[item_id]
