from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.schemas import Macro, NutritionTotals

ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
LongText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=600)]
Goal = Literal["maintain", "lose", "gain", "performance"]


class PlanRequest(BaseModel):
    age: int = Field(ge=18, le=120)
    height_cm: float = Field(ge=100, le=250)
    weight_kg: float = Field(ge=30, le=400)
    goal: Goal
    calorie_target: int = Field(ge=1200, le=6000)
    diet: str = Field(default="", max_length=300)
    allergies: str = Field(default="", max_length=300)
    restrictions: str = Field(default="", max_length=300)
    budget: ShortText
    meal_count: int = Field(ge=1, le=6)


class ProfileInput(BaseModel):
    display_name: ShortText
    age: int | None = Field(default=None, ge=18, le=120)
    height_cm: float | None = Field(default=None, ge=100, le=250)
    weight_kg: float | None = Field(default=None, ge=30, le=400)
    goal: Goal = "maintain"
    calorie_target: int = Field(ge=1200, le=6000)
    protein_target: int = Field(ge=1, le=500)
    carbs_target: int = Field(ge=1, le=900)
    fat_target: int = Field(ge=1, le=400)
    diet: str = Field(default="", max_length=300)
    allergies: str = Field(default="", max_length=300)
    restrictions: str = Field(default="", max_length=300)


class Ingredient(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: ShortText
    quantity: float = Field(gt=0, le=10000, allow_inf_nan=False)
    unit: Literal["g", "ml", "piece", "tsp", "tbsp"]


class Meal(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: ShortText
    calories: int = Field(ge=1, le=6000)
    protein: Macro
    carbs: Macro
    fat: Macro
    ingredients: list[Ingredient] = Field(min_length=1, max_length=20)
    instructions: list[LongText] = Field(min_length=1, max_length=12)


class MealPlan(BaseModel):
    model_config = ConfigDict(extra="forbid")
    meals: list[Meal] = Field(min_length=1, max_length=6)


class ShoppingItem(Ingredient):
    id: int
    checked: bool = False
    quantity: float = Field(gt=0, le=1200000, allow_inf_nan=False)


class SavedPlan(MealPlan):
    id: int
    model: str
    generated_at: datetime
    nutrition_estimated: Literal[True] = True
    totals: NutritionTotals
    shopping: list[ShoppingItem]


class ShoppingUpdate(BaseModel):
    checked: bool
