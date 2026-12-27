import * as math from '../projection-math.js'

export function projectionStatic(name:string,args:any[]){
  switch(name){
    case 'create_depth_correction':return math.projectionCreateDepthCorrection(args[0])
    case 'create_light_atlas_rect':return math.projectionCreateLightAtlasRect(args[0])
    case 'create_perspective':return math.projectionCreatePerspective(args[0],args[1],args[2],args[3],args[4])
    case 'create_perspective_hmd':return math.projectionCreatePerspectiveHmd(args[0],args[1],args[2],args[3],args[4],args[5],args[6],args[7])
    case 'create_for_hmd':return math.projectionCreateForHmd(args[0],args[1],args[2],args[3],args[4],args[5],args[6],args[7])
    case 'create_orthogonal':return math.projectionCreateOrthogonal(args[0],args[1],args[2],args[3],args[4],args[5])
    case 'create_orthogonal_aspect':return math.projectionCreateOrthogonalAspect(args[0],args[1],args[2],args[3],args[4])
    case 'create_frustum':return math.projectionCreateFrustum(args[0],args[1],args[2],args[3],args[4],args[5])
    case 'create_frustum_aspect':return math.projectionCreateFrustumAspect(args[0],args[1],args[2],args[3],args[4],args[5])
    case 'create_fit_aabb':return math.projectionCreateFitAabb(args[0])
    case 'get_fovy':return math.projectionGetFovy(args[0],args[1])
  }
  throw TypeError('Unknown Projection static method '+name)
}
export function projectionCall(p:math.Projection,name:string,args:any[]){
  switch(name){
    case 'determinant':return math.projectionDeterminant(p)
    case 'perspective_znear_adjusted':return math.projectionPerspectiveZnearAdjusted(p,args[0])
    case 'get_projection_plane':return math.projectionGetProjectionPlane(p,args[0])
    case 'flipped_y':return math.projectionFlippedY(p)
    case 'jitter_offseted':return math.projectionJitterOffseted(p,args[0])
    case 'get_z_far':return math.projectionGetZFar(p)
    case 'get_z_near':return math.projectionGetZNear(p)
    case 'get_aspect':return math.projectionGetAspect(p)
    case 'get_fov':return math.projectionGetFov(p)
    case 'is_orthogonal':return math.projectionIsOrthogonal(p)
    case 'get_viewport_half_extents':return math.projectionGetViewportHalfExtents(p)
    case 'get_far_plane_half_extents':return math.projectionGetFarPlaneHalfExtents(p)
    case 'inverse':return math.projectionInverse(p)
    case 'get_pixels_per_meter':return math.projectionGetPixelsPerMeter(p,args[0])
    case 'get_lod_multiplier':return math.projectionGetLodMultiplier(p)
  }
  throw TypeError('Unknown Projection method '+name)
}
