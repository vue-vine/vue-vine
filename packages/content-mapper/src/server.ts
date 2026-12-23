import { runContentMapper } from 'ts-content-mapper'
import { createVueVineContentMapper } from './mapper'

runContentMapper(createVueVineContentMapper())
