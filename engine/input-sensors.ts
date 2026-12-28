import {GDObject} from './object.js'
import {Quaternion,Vector3} from './value.js'

// Godot's Input singleton stores the last sample, including values injected by
// script. Key/focus resets and the end of an input frame do not consume it.
type Axes=Pick<Vector3,'x'|'y'|'z'>
type Rotation=Pick<Quaternion,'x'|'y'|'z'|'w'>
const vector=({x,y,z}:Axes)=>new Vector3(x,y,z)
const rotation=({x,y,z,w}:Rotation)=>new Quaternion(x,y,z,w)

export class SensorInput extends GDObject {
  private readonly sensors={
    acceleration:new Vector3(),gravity:new Vector3(),gyroscope:new Vector3(),
    field:new Vector3(),orientation:new Quaternion()
  }

  get_accelerometer(){return vector(this.sensors.acceleration)}
  set_accelerometer(value:Axes){this.sensors.acceleration=vector(value)}
  get_gravity(){return vector(this.sensors.gravity)}
  set_gravity(value:Axes){this.sensors.gravity=vector(value)}
  get_gyroscope(){return vector(this.sensors.gyroscope)}
  set_gyroscope(value:Axes){this.sensors.gyroscope=vector(value)}
  get_magnetometer(){return vector(this.sensors.field)}
  set_magnetometer(value:Axes){this.sensors.field=vector(value)}
  get_device_orientation(){return rotation(this.sensors.orientation)}
  set_device_orientation(value:Rotation){this.sensors.orientation=rotation(value)}
}
