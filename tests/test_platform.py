import io
import json
import os
import unittest
import uuid
from unittest.mock import patch
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from fastapi import HTTPException
from pydantic import SecretStr

from app.core import gemini
from app.core.database import get_engine
from app.features import PlanRequest, ShoppingUpdate
from app.models import User
from app.routers import planner
from sqlalchemy import select
from sqlalchemy.orm import Session

BASE = os.getenv("TEST_BASE_URL", "http://127.0.0.1:8000")
DATE = "2026-11-10"
PASSWORD = "qa-only-passphrase-12345"
PREFERENCES = PlanRequest(
    age=30, height_cm=170, weight_kg=65, goal="maintain", calorie_target=2000,
    budget="INR 400 per day", meal_count=2,
)
MEAL = {
    "name": "QA lentils", "calories": 1000, "protein": 45, "carbs": 110, "fat": 42,
    "ingredients": [{"name": "Lentils", "quantity": 200, "unit": "g"}],
    "instructions": ["Cook lentils until tender."],
}
PLAN = {"meals": [MEAL, MEAL]}


def call(path, method="GET", payload=None, token=None):
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    body = None if payload is None else json.dumps(payload).encode()
    if body is not None:
        headers["Content-Type"] = "application/json"
    request = Request(BASE + path, data=body, headers=headers, method=method)
    try:
        response = urlopen(request, timeout=10)
    except HTTPError as error:
        response = error
    with response:
        data = response.read()
        return response.status, json.loads(data) if data else None


class PlatformTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        run_id = uuid.uuid4().hex[:10]
        cls.account = {"email": os.getenv("QA_BROWSER_FIXTURE") or f"qa-{run_id}@example.com", "password": PASSWORD}
        cls.other = {"email": f"qa-peer-{run_id}@example.com", "password": PASSWORD}
        for account in (cls.account, cls.other):
            status, _ = call("/auth/register", "POST", account)
            if status != 201:
                raise AssertionError(f"Registration failed with HTTP {status}")
        cls.token = call("/auth/login", "POST", cls.account)[1]["access_token"]
        cls.other_token = call("/auth/login", "POST", cls.other)[1]["access_token"]

    def test_authentication_and_password_hash(self):
        self.assertEqual(call("/auth/register", "POST", self.account)[0], 409)
        self.assertEqual(call("/auth/login", "POST", {**self.account, "password": "incorrect-password"})[0], 401)
        self.assertEqual(call("/auth/me")[0], 401)
        self.assertEqual(call("/auth/me", token=self.token)[1]["email"], self.account["email"])
        with Session(get_engine()) as db:
            user = db.scalar(select(User).where(User.email == self.account["email"]))
            self.assertTrue(user.password_hash.startswith("$argon2id$"))
            self.assertNotEqual(user.password_hash, PASSWORD)

    def test_diary_crud_pagination_week_and_isolation(self):
        entry = {
            "log_date": DATE, "name": "QA rice", "serving": "1 bowl",
            "calories": 240, "protein": 6, "carbs": 45, "fat": 2.5,
        }
        self.assertEqual(call("/food-logs", "POST", entry)[0], 401)
        self.assertEqual(call("/food-logs", "POST", {**entry, "fat": -1}, self.token)[0], 422)
        first = call("/food-logs", "POST", entry, self.token)[1]
        second = call("/food-logs", "POST", entry, self.token)[1]
        url = f"/food-logs?log_date={DATE}&limit=1"
        status, page = call(url, token=self.token)
        self.assertEqual(status, 200)
        self.assertEqual(page["next_offset"], 1)
        self.assertEqual(page["items"][0]["id"], second["id"])
        self.assertEqual(page["totals"], {"calories": 480, "protein": 12, "carbs": 90, "fat": 5})
        self.assertEqual(call(url + "&offset=1", token=self.token)[1]["items"][0]["id"], first["id"])
        self.assertEqual(call(url, token=self.other_token)[1]["items"], [])
        path = f"/food-logs/{first['id']}"
        self.assertEqual(call(path, "PUT", entry, self.other_token)[0], 404)
        self.assertEqual(call(path, "DELETE", token=self.other_token)[0], 404)
        self.assertEqual(call(path, "PUT", {**entry, "calories": 300}, self.token)[1]["calories"], 300)
        days = call(f"/nutrition/weekly?end={DATE}", token=self.token)[1]
        self.assertEqual(len(days), 7)
        self.assertEqual(days[-1]["calories"], 540)
        self.assertEqual(call(path, "DELETE", token=self.token)[0], 204)
        self.assertEqual(call(url, token=self.token)[1]["totals"]["calories"], 240)
        self.assertEqual(call(f"/food-logs?log_date={DATE}&limit=0", token=self.token)[0], 422)

    def test_profile_scope_and_persistence(self):
        settings = {
            "display_name": "QA profile", "calorie_target": 2000, "protein_target": 100,
            "carbs_target": 200, "fat_target": 70,
        }
        self.assertEqual(call("/profile")[0], 401)
        self.assertEqual(call("/profile", "PUT", settings, self.token)[0], 200)
        self.assertEqual(call("/profile", token=self.token)[1]["display_name"], "QA profile")
        self.assertEqual(call("/profile", token=self.other_token), (200, None))

    def test_readiness_and_missing_provider_key(self):
        self.assertEqual(call("/health"), (200, {"status": "ok"}))
        self.assertEqual(call("/ready"), (200, {"status": "ready"}))
        self.assertEqual(call("/meal-plans", "POST", PREFERENCES.model_dump())[0], 401)
        self.assertEqual(call("/meal-plans", "POST", PREFERENCES.model_dump(), self.token)[0], 503)
        self.assertEqual(call("/meal-plans/latest", token=self.other_token), (200, None))

    def test_plan_storage_shopping_and_cross_account_access(self):
        with Session(get_engine()) as db:
            user = db.scalar(select(User).where(User.email == self.account["email"]))
            with patch.object(planner, "generate_plan", return_value=gemini.MealPlan.model_validate(PLAN)):
                saved = planner.create_plan(PREFERENCES, user, db)
        self.assertEqual(saved.totals.calories, 2000)
        self.assertEqual(len(saved.shopping), 1)
        self.assertEqual(saved.shopping[0].quantity, 400)
        self.assertTrue(saved.nutrition_estimated)
        path = f"/meal-plans/{saved.id}/shopping/0"
        self.assertEqual(call(path, "PUT", {"checked": True}, self.other_token)[0], 404)
        self.assertEqual(call(path, "PUT", {"checked": True}, self.token)[0], 200)
        self.assertTrue(call("/meal-plans/latest", token=self.token)[1]["shopping"][0]["checked"])


class GeminiTests(unittest.TestCase):
    def setUp(self):
        settings = type("Settings", (), {"gemini_api_key": SecretStr("unit-test-placeholder")})()
        self.addCleanup(patch.stopall)
        patch.object(gemini, "get_settings", return_value=settings).start()
        self.http = patch.object(gemini, "urlopen").start()

    def respond(self, payload, reason="STOP"):
        envelope = {"candidates": [{"finishReason": reason, "content": {"parts": [{"text": payload}]}}]}
        self.http.return_value = io.BytesIO(json.dumps(envelope).encode())

    def test_structured_output_and_request_contract(self):
        self.respond(json.dumps(PLAN))
        self.assertEqual(len(gemini.generate_plan(PREFERENCES).meals), 2)
        request = self.http.call_args.args[0]
        body = json.loads(request.data)
        self.assertEqual(body["generationConfig"]["responseMimeType"], "application/json")
        self.assertIn("responseJsonSchema", body["generationConfig"])
        self.assertEqual(request.get_header("X-goog-api-key"), "unit-test-placeholder")
        self.assertNotIn("unit-test-placeholder", request.full_url)

    def test_invalid_json_wrong_meal_count_and_negative_macros(self):
        invalid = {"meals": [{**MEAL, "protein": -3}, MEAL]}
        for result in ("not JSON", json.dumps({"meals": [MEAL]}), json.dumps(invalid)):
            with self.subTest(result=result):
                self.respond(result)
                with self.assertRaises(HTTPException) as caught:
                    gemini.generate_plan(PREFERENCES)
                self.assertEqual(caught.exception.status_code, 502)

    def test_quota_provider_errors_and_timeout(self):
        for upstream, expected in ((429, 429), (403, 503), (500, 502)):
            with self.subTest(upstream=upstream):
                self.http.side_effect = HTTPError(gemini.ENDPOINT, upstream, "stub", {}, None)
                with self.assertRaises(HTTPException) as caught:
                    gemini.generate_plan(PREFERENCES)
                self.assertEqual(caught.exception.status_code, expected)
        self.http.side_effect = URLError("stub")
        with self.assertRaises(HTTPException) as caught:
            gemini.generate_plan(PREFERENCES)
        self.assertEqual(caught.exception.status_code, 503)


if __name__ == "__main__":
    unittest.main(verbosity=2)
