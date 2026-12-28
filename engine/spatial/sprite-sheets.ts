import {spriteSheet} from '../sprite-sheet.js'
import {CanvasSprite,SpriteBase3D} from './sprite-base.js'
import type {Texture} from './resources.js'

export const Sprite3D=/* @__PURE__ */spriteSheet<typeof SpriteBase3D,Texture>(SpriteBase3D,'Sprite3D')
export const Sprite2D=/* @__PURE__ */spriteSheet<typeof CanvasSprite,Texture>(CanvasSprite)
