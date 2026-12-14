import '@fontsource/fraunces/latin-600.css'
import '@fontsource/fraunces/latin-600-italic.css'
import '@fontsource/barlow-condensed/latin-500.css'
import '@fontsource/barlow-condensed/latin-600.css'
import './style.css'
import { Game } from './game/game'

const canvas = document.querySelector<HTMLCanvasElement>('#view')
if (!canvas) throw new Error('Missing canvas')

const game = new Game(canvas)
game.start()
