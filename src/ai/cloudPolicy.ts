/**
 * Welche Aktionstypen die Cloud-KI überhaupt VORSCHLAGEN darf (Mindestrechte). Spiegelt `ACTION_TYPES` im Backend
 * (`backend/services/action_validator.py`); ein Test hält beide Listen synchron. Das Frontend prüft zusätzlich selbst (Verteidigung in der Tiefe).
 *
 * Bewusst NICHT freigegeben für die KI:
 *  - `add_food`, `remove_food`, `update_recipe`: KI darf keine Nährwerte oder Lebensmitteldaten festlegen (Nährwerte entstehen deterministisch/aus Quellen).
 *  - `update_user_profile` (Alter, Größe, Geschlecht, Personen, Mahlzeitenzahl), `set_calorie_mode`: nur durch den Nutzer selbst.
 *  - Erlaubt, aber nur als bestätigungspflichtiger Vorschlag: Ernährungsziel, Aktivität, Gewicht, Zielgewicht und `update_calorie_target`
 *    (dauerhaft = manuelles Ziel; die Engine zeigt Abweichungen/Warnungen). `update_food_preferences` darf Ausschlüsse nie aufheben (Backend lässt `allowed` nicht zu).
 *  - `update_pantry` (Kühlschrank) ist erlaubt: nur Lebensmittel aus der eigenen Liste, Klasse A, keine Nährwerte.
 *  - `set_slot_foods` (Mahlzeit aus genannten Lebensmitteln und Mengen) ist erlaubt: Nährwerte rechnet die Engine, Vorschau + Bestätigung wie immer.
 *  - Allergien/Unverträglichkeiten (Klasse C): dafür existiert gar keine Aktion.
 * Jeder Vorschlag läuft danach durch die Action Engine (Schema, Geschäftsregeln, Klasse, Vorschau) und braucht die Bestätigung des Nutzers.
 */
export const CLOUD_ACTION_TYPES = [
  'swap_meal', 'add_meal', 'remove_meal', 'set_portion', 'create_recipe', 'exclude_food', 'add_shopping_item',
  'update_calorie_target', 'update_macros', 'set_diets', 'update_food_preferences', 'update_shopping_list', 'update_pantry',
  'regenerate_plan', 'update_nutrition_goal', 'update_activity_level', 'update_weight', 'update_target_weight', 'set_slot_foods',
] as const

const SET = new Set<string>(CLOUD_ACTION_TYPES)
export const isCloudAllowed = (type: unknown): boolean => typeof type === 'string' && SET.has(type)
