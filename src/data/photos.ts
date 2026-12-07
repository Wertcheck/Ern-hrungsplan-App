import { RECIPE_IMAGES, type RecipeImage } from './recipeImages'
import { PEXELS_IMAGES } from './recipeImagesPexels'

/** Alle lizenzgeprüften Rezeptfotos (Commons + manuell geprüfte Pexels-Fotos). Rezepte ohne Eintrag haben bewusst kein Foto. */
export const ALL_RECIPE_IMAGES: Record<string, RecipeImage> = { ...RECIPE_IMAGES, ...PEXELS_IMAGES }
