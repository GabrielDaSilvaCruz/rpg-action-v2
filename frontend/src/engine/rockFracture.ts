import * as T from 'three';

// A plane is expressed in each mesh's bind coordinates. The cached GLB and
// its other instances stay untouched. Interpolate the UVs along every cut.
type Vertex = { p: T.Vector3; n: T.Vector3; uv: T.Vector2 };
export function chipRock(source: T.BufferGeometry, plane: T.Plane) {
  const { position, normal, uv } = source.attributes;
  const index = source.index;
  const vertex = (i: number): Vertex => {
    const j = index ? index.getX(i) : i;
    return {
      p: new T.Vector3().fromBufferAttribute(position, j),
      n: normal ? new T.Vector3().fromBufferAttribute(normal, j) : new T.Vector3(),
      uv: uv ? new T.Vector2(uv.getX(j), uv.getY(j)) : new T.Vector2(),
    };
  };
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [];
  const rim: T.Vector3[] = [];
  function triangle(a: Vertex, b: Vertex, c: Vertex) {
    for (const v of [a, b, c]) {
      positions.push(v.p.x, v.p.y, v.p.z);
      normals.push(v.n.x, v.n.y, v.n.z);
      uvs.push(v.uv.x, v.uv.y);
    }
  }
  for (let i = 0; i < (index?.count ?? position.count); i += 3) {
    const face = [vertex(i), vertex(i+1), vertex(i+2)];
    const kept: Vertex[] = [];
    for (let j = 0; j < 3; j++) {
      const a = face[j], b = face[(j+1)%3];
      const da = plane.distanceToPoint(a.p), db = plane.distanceToPoint(b.p);
      if (da <= 0) kept.push(a);
      if ((da > 0) === (db > 0)) continue;
      const t = da / (da-db);
      const p = a.p.clone().lerp(b.p, t);
      kept.push({ p, n: a.n.clone().lerp(b.n,t).normalize(), uv: a.uv.clone().lerp(b.uv,t) });
      rim.push(p);
    }
    for (let j = 2; j < kept.length; j++) triangle(kept[0], kept[j-1], kept[j]);
  }
  if (rim.length < 6) return source;

  // Close the cut with a shallow, faceted recess. Preserve each intersected
  // edge rather than sorting the points, including triangles at UV seams.
  const center = new T.Vector3();
  for (const p of rim) center.add(p);
  center.divideScalar(rim.length);
  let radius = 0;
  for (const p of rim) radius = Math.max(radius, p.distanceTo(center));
  if (radius < 1e-6) return source;
  center.addScaledVector(plane.normal, -.135 * radius);
  const tangent = new T.Vector3(0,1,0);
  if (Math.abs(plane.normal.y) > .9) tangent.set(1,0,0);
  tangent.cross(plane.normal).normalize();
  const bitangent = new T.Vector3().crossVectors(plane.normal,tangent);
  const delta = new T.Vector3();
  for (let i = 0; i < rim.length; i += 2) {
    let a = rim[i], b = rim[i+1];
    const n = T.Triangle.getNormal(a,b,center,new T.Vector3());
    if (n.lengthSq() === 0) continue;
    if (n.dot(plane.normal) < 0) { n.negate(); [a,b] = [b,a]; }
    const facet = (p: T.Vector3): Vertex => {
      delta.subVectors(p,center).multiplyScalar(.18/radius);
      return { p, n, uv: new T.Vector2(.42+delta.dot(tangent),.29+delta.dot(bitangent)) };
    };
    triangle(facet(a), facet(b), facet(center));
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals,3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs,2));
  if (!normal) geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
