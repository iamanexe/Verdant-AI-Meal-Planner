from datetime import date
from typing import Annotated

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints


class Credentials(BaseModel):
    email: EmailStr
    password: str = Field(min_length=12, max_length=128)


class Account(BaseModel):
    id: int
    email: EmailStr

    model_config = ConfigDict(from_attributes=True)


class AccessToken(BaseModel):
    access_token: str
    token_type: str = "bearer"


class FoodDay(BaseModel):
    log_date: date


Macro = Annotated[float, Field(ge=0, le=5000, allow_inf_nan=False)]


class FoodEntry(FoodDay):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    serving: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    calories: int = Field(ge=0, le=20000)
    protein: Macro
    carbs: Macro
    fat: Macro


class SavedFood(FoodEntry):
    id: int

    model_config = ConfigDict(from_attributes=True)


class NutritionTotals(BaseModel):
    calories: int
    protein: float
    carbs: float
    fat: float


class FoodPage(BaseModel):
    items: list[SavedFood]
    next_offset: int | None
    totals: NutritionTotals


class DailyNutrition(NutritionTotals):
    log_date: date
