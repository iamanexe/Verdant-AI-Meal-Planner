from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles

from app.routers.nutrition import router as nutrition_router
from app.routers.planner import router as planner_router
from app.routers.health import router as health_router
from app.routers.auth import router as auth_router
from app.routers.food_logs import router as food_logs_router

app = FastAPI(
    title="AI Meal Planner",
    description="Meal planning and nutrition information are for general guidance and do not constitute medical advice.",
)
app.include_router(health_router)
app.include_router(auth_router)
app.include_router(food_logs_router)
app.include_router(nutrition_router)
app.include_router(planner_router)
app.mount("/ui", StaticFiles(directory=Path(__file__).parent / "frontend", html=True), name="frontend")


@app.get("/", include_in_schema=False)
def home() -> RedirectResponse:
    return RedirectResponse("/ui/")
