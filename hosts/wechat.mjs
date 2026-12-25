import {miniHost} from './mini.mjs'
export const platform=()=>wx
export const host=config=>miniHost(config,platform())
