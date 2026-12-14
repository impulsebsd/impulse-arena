import type { Directory } from './directory'
import type { Room } from './room'

export interface Env {
  ROOM: DurableObjectNamespace<Room>
  DIRECTORY: DurableObjectNamespace<Directory>
}
