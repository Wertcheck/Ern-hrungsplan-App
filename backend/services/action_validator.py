"""Struktur-/Katalogpruefung der KI-Aktionsvorschlaege. Fuehrt nichts aus."""

from __future__ import annotations

from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from ..ai.providers.base_provider import ToolSpec
from .nutrition_context import S32, S100, S200, S300, NutritionContext, collect_valid_ids

MAX_PROPOSALS = 10
TOOL_NAME = "propose_actions"
Slot = Literal["fruehstueck", "mittag", "abend", "snack"]
Factor = Annotated[float, Field(ge=0.25, le=3.0, allow_inf_nan=False)]
Name80 = Annotated[str, Field(max_length=80, min_length=1)]


class _A(BaseModel):
    model_config = ConfigDict(extra="ignore")
    reason: S300 | None = None


class SwapMeal(_A):
    type: Literal["swap_meal"]
    date: S32
    meal_id: S100
    recipe_id: S100


class AddMeal(_A):
    type: Literal["add_meal"]
    date: S32
    slot: Slot
    recipe_id: S100
    portion_factor: Factor | None = None


class RemoveMeal(_A):
    type: Literal["remove_meal"]
    date: S32
    meal_id: S100


class SetPortion(_A):
    type: Literal["set_portion"]
    date: S32
    meal_id: S100
    portion_factor: Factor


class Ingredient(BaseModel):
    model_config = ConfigDict(extra="ignore")
    food_name: S200
    grams: Annotated[float, Field(ge=0.1, le=3000, allow_inf_nan=False)]


class CreateRecipe(_A):
    type: Literal["create_recipe"]
    name: Annotated[str, Field(min_length=1, max_length=80)]
    slots: Annotated[list[Slot], Field(min_length=1, max_length=4)]
    ingredients: Annotated[list[Ingredient], Field(min_length=1, max_length=30)]
    steps: Annotated[list[S300], Field(max_length=15)] = []


class ExcludeFood(_A):
    type: Literal["exclude_food"]
    food_name: S200


class AddShoppingItem(_A):
    type: Literal["add_shopping_item"]
    name: S200
    amount: S100 | None = None


# --- Erweiterte Aktionen (AP3). Das Backend prueft nur Struktur und Katalog; Grenzen, Konflikte, Aktionsklasse und Vorschau
# bestimmt die deterministische Action Engine im Frontend. Bewusst NICHT vorhanden: Profil-Stammdaten, Lebensmittel anlegen/loeschen
# (KI darf keine Naehrwerte festlegen), Rezepte bearbeiten, Kalorienmodus-Umschaltung, Allergien/Unvertraeglichkeiten, Aufheben von Ausschluessen.
# Hinweis: update_calorie_target mit scope=permanent setzt nach Bestaetigung ein manuelles Ziel (Engine); Ernaehrungsziel, Aktivitaet, Gewicht
# und Zielgewicht sind als Vorschlag erlaubt (mit Bestaetigung), Stammdaten (Alter, Groesse, Geschlecht, Personen) nicht.
Style = Literal["carnivore", "vegan", "vegetarisch", "pescetarisch", "flexitarisch", "keto", "lowcarb",
                "highprotein", "paleo", "mediterran", "basisch", "mischkost"]
# "allowed" (Sperre aufheben) ist fuer die KI bewusst nicht vorgesehen: Ausschluesse duerfen nie gelockert werden.
Preference = Literal["favorite", "unfavorite", "preferred", "not_preferred", "excluded"]


class UpdateCalorieTarget(_A):
    type: Literal["update_calorie_target"]
    kcal: Annotated[float, Field(ge=800, le=6000, allow_inf_nan=False)]
    scope: Literal["today", "permanent", "date"]
    date: S32 | None = None


class UpdateMacros(_A):
    type: Literal["update_macros"]
    protein_g: Annotated[float, Field(ge=0, le=600, allow_inf_nan=False)] | None = None
    carbs_g: Annotated[float, Field(ge=0, le=1000, allow_inf_nan=False)] | None = None
    fat_g: Annotated[float, Field(ge=0, le=500, allow_inf_nan=False)] | None = None
    reset: bool | None = None


class SetDiets(_A):
    type: Literal["set_diets"]
    styles: Annotated[list[Style], Field(min_length=1, max_length=4)]
    mode: Literal["set", "add", "remove"] = "set"


class UpdateFoodPreferences(_A):
    type: Literal["update_food_preferences"]
    food_name: S200
    preference: Preference


class UpdateShoppingList(_A):
    type: Literal["update_shopping_list"]
    op: Literal["add", "remove", "check", "uncheck"]
    name: S200
    amount: S100 | None = None


class UpdatePantry(_A):
    type: Literal["update_pantry"]
    op: Literal["add", "remove", "clear"]
    food_name: S200 | None = None


class RegeneratePlan(_A):
    type: Literal["regenerate_plan"]
    scope: Literal["day", "week", "month"]
    date: S32 | None = None


class UpdateNutritionGoal(_A):
    type: Literal["update_nutrition_goal"]
    goal: Literal["halten", "reduzieren", "aufbauen", "ausgewogen"]


class UpdateActivityLevel(_A):
    type: Literal["update_activity_level"]
    activity: Literal["sitzend", "leicht", "moderat", "hoch"]


class UpdateWeight(_A):
    type: Literal["update_weight"]
    kg: Annotated[float, Field(ge=30, le=300, allow_inf_nan=False)]
    date: S32 | None = None


class UpdateTargetWeight(_A):
    type: Literal["update_target_weight"]
    kg: Annotated[float, Field(ge=30, le=300, allow_inf_nan=False)]


class SlotFood(BaseModel):
    model_config = ConfigDict(extra="ignore")
    food_name: S200
    grams: Annotated[float, Field(ge=1, le=3000, allow_inf_nan=False)] | None = None
    count: Annotated[float, Field(ge=0.5, le=20, allow_inf_nan=False)] | None = None


class SetSlotFoods(_A):
    """Mahlzeit aus vom Nutzer genannten Lebensmitteln und Mengen; Naehrwerte und Regeln prueft die Engine im Frontend."""
    type: Literal["set_slot_foods"]
    slot: Slot
    items: Annotated[list[SlotFood], Field(min_length=1, max_length=6)]
    dates: Annotated[list[S32], Field(min_length=1, max_length=31)]


Action = Annotated[
    Union[SwapMeal, AddMeal, RemoveMeal, SetPortion, CreateRecipe, ExcludeFood, AddShoppingItem,
          UpdateCalorieTarget, UpdateMacros, SetDiets, UpdateFoodPreferences, UpdateShoppingList, UpdatePantry, RegeneratePlan,
          UpdateNutritionGoal, UpdateActivityLevel, UpdateWeight, UpdateTargetWeight, SetSlotFoods],
    Field(discriminator="type"),
]
_ADAPTER: TypeAdapter = TypeAdapter(Action)
ACTION_TYPES = {
    "swap_meal", "add_meal", "remove_meal", "set_portion", "create_recipe", "exclude_food", "add_shopping_item",
    "update_calorie_target", "update_macros", "set_diets", "update_food_preferences", "update_shopping_list",
    "update_pantry", "regenerate_plan", "update_nutrition_goal", "update_activity_level", "update_weight", "update_target_weight", "set_slot_foods",
}


def _inline(node: Any, defs: dict) -> Any:
    if isinstance(node, dict):
        if "$ref" in node:
            return _inline(defs[node["$ref"].split("/")[-1]], defs)
        out: dict = {}
        for k, v in node.items():
            if k in ("title", "discriminator", "$defs"):
                continue
            if k == "properties" and isinstance(v, dict):
                out[k] = {pk: _inline(pv, defs) for pk, pv in v.items()}
                continue
            out["anyOf" if k == "oneOf" else k] = _inline(v, defs)
        return out
    if isinstance(node, list):
        return [_inline(x, defs) for x in node]
    return node


def propose_actions_tool() -> ToolSpec:
    schema = _ADAPTER.json_schema(mode="validation")
    item = _inline(schema, schema.get("$defs", {}))
    params = {
        "type": "object",
        "properties": {"proposals": {"type": "array", "items": item, "maxItems": MAX_PROPOSALS}},
        "required": ["proposals"],
    }
    return ToolSpec(
        name=TOOL_NAME,
        description=(
            "Schlaegt Planaenderungen vor. Nur Vorschlaege: der Nutzer muss jede Aenderung selbst bestaetigen. "
            "Verwende ausschliesslich IDs, Daten und Lebensmittelnamen aus dem Kontext."
        ),
        parameters=params,
    )


def _reject(raw: Any, reason: str) -> dict:
    t = raw.get("type") if isinstance(raw, dict) else None
    return {"type": str(t)[:40] if isinstance(t, str) and t else "unknown", "reason": reason}


def _err_reason(e: ValidationError) -> str:
    first = e.errors(include_input=False, include_url=False)[0]
    loc = ".".join(str(x) for x in first["loc"][1:]) or "Aktion"
    return f"Ungueltige Felder ({loc}: {first['msg']})"[:300]


def validate_proposals(raw_list: Any, ctx: NutritionContext | None) -> tuple[list[dict], list[dict]]:
    accepted: list[dict] = []
    rejected: list[dict] = []
    if not isinstance(raw_list, list):
        return [], [{"type": "unknown", "reason": "proposals ist keine Liste"}]
    ids = collect_valid_ids(ctx)
    for n, raw in enumerate(raw_list):
        if n >= MAX_PROPOSALS:
            rejected.append(_reject(raw, f"Zu viele Vorschlaege (maximal {MAX_PROPOSALS})"))
            continue
        if not isinstance(raw, dict) or raw.get("type") not in ACTION_TYPES:
            rejected.append(_reject(raw, "Unbekannter Aktionstyp"))
            continue
        try:
            act = _ADAPTER.validate_python(raw)
        except ValidationError as e:
            rejected.append(_reject(raw, _err_reason(e)))
            continue
        reason = _check(act, ids, ctx)
        if reason:
            rejected.append({"type": act.type, "reason": reason})
        else:
            accepted.append(act.model_dump(exclude_none=True))
    return accepted, rejected


def _check(act: Any, ids, ctx: NutritionContext | None) -> str | None:
    t = act.type
    if t in ("exclude_food", "add_shopping_item", "update_shopping_list", "update_pantry", "update_food_preferences", "set_diets",
             "update_nutrition_goal", "update_activity_level", "update_weight", "update_target_weight"):
        return None
    if t == "update_macros":
        if act.reset is not True and act.protein_g is None and act.carbs_g is None and act.fat_g is None:
            return "Kein Makroziel angegeben"
        return None
    if t in ("update_calorie_target", "regenerate_plan"):
        d = act.date
        if t == "update_calorie_target" and act.scope == "date" and not d:
            return "Fuer ein Tagesziel an einem bestimmten Datum fehlt das Datum"
        if d is not None:
            if ctx is None or ctx.plan is None:
                return "Kein Plan im Kontext uebermittelt"
            if d not in ids.dates:
                return f"Datum nicht im Plan: {d[:32]}"
        return None
    if t == "set_slot_foods":
        if any(i.grams is None and i.count is None for i in act.items):
            return "Zu mindestens einem Lebensmittel fehlt die Menge"
        if ctx is None or ctx.plan is None:
            return "Kein Plan im Kontext uebermittelt"
        bad = next((d for d in act.dates if d not in ids.dates), None)
        return f"Datum nicht im Plan: {bad[:32]}" if bad else None
    if t == "create_recipe":
        if not ids.foods:
            return "Kein Lebensmittelkatalog uebermittelt"
        for ing in act.ingredients:
            if ing.food_name.strip().lower() not in ids.foods:
                return f"Zutat nicht im Lebensmittelkatalog: {ing.food_name[:60]}"
        return None
    if ctx is None or ctx.plan is None:
        return "Kein Plan im Kontext uebermittelt"
    if act.date not in ids.dates:
        return f"Datum nicht im Plan: {act.date[:32]}"
    if t in ("swap_meal", "remove_meal", "set_portion"):
        meals = ids.meals_by_date.get(act.date, {})
        if act.meal_id not in meals:
            return f"meal_id nicht im Plan fuer {act.date}: {act.meal_id[:60]}"
    if t in ("swap_meal", "add_meal"):
        if act.recipe_id not in ids.recipe_ids:
            return f"recipe_id nicht im Rezeptkatalog: {act.recipe_id[:60]}"
        if t == "swap_meal" and ids.meals_by_date[act.date].get(act.meal_id) == act.recipe_id:
            return "Rezept ist bereits fuer diese Mahlzeit geplant"
    return None
