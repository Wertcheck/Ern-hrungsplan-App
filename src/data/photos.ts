import { RECIPE_IMAGES, type RecipeImage } from './recipeImages'
import { PEXELS_IMAGES } from './recipeImagesPexels'
import { FLICKR_IMAGES } from './recipeImagesFlickr'
import { OWN_IMAGES } from './recipeImagesOwn'

/** Alle Rezeptbilder: Fotos mit Lizenznachweis (Commons, Pexels, Flickr) und selbst gebaute 3D-Bilder. Jedes mitgelieferte Rezept hat eines. */
export const ALL_RECIPE_IMAGES: Record<string, RecipeImage> = { ...RECIPE_IMAGES, ...PEXELS_IMAGES, ...FLICKR_IMAGES, ...OWN_IMAGES }

/** Selbst gebautes 3D-Bild (kein Foto) – wird in der App so gekennzeichnet. */
export const isOwnImage = (img: RecipeImage) => img.license === 'Eigenes 3D-Bild'
export const imageSource = (img: RecipeImage) => isOwnImage(img) ? 'eigene 3D-Bilder' : img.license === 'Pexels License' ? 'Pexels' : /flickr\.com/.test(img.page) ? 'Flickr' : 'Wikimedia Commons'
