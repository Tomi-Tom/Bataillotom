/**
 * Le tableau éclairé en direct — palier « Splendide » seulement.
 *
 * Repris tel quel de Belotom (le module y est écrit pour la collection). Un
 * shader écrit à la main (≈ 2 Ko, sans bibliothèque) relit l'albédo, le
 * relief et la brillance peints par `peinture.ts`, et les éclaire par deux
 * lumières : le tube fluo, qui suit un peu le pointeur et dont le reflet
 * glisse sur le tableau blanc, et une lumière basse qui va vers le joueur qui
 * a la main. Rendu à 0,75 × la résolution,
 * redessiné seulement quand une lumière bouge. Chargé à la demande (`import()`),
 * il ne coûte rien aux autres paliers.
 *
 * Deux corrections de précision, trouvées sur la maquette :
 * - `highp` quand le GPU l'a. En `mediump`, beaucoup de GPU calculent en fp16
 *   (10 bits de mantisse) : `x² + y²` en pixels dépasse 65 504 dès ~256 px,
 *   et la lumière partait en haut à gauche sur un écran de 1 920 px ;
 * - toutes les distances en unités normalisées (`uK = 1 / max(W, H)`), pour
 *   rester juste même là où seul `mediump` existe.
 */

import { LUMIERE } from './peinture.js';

const VS =
  'attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}';

const FS = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v;uniform sampler2D uA,uH,uS;uniform vec2 uTex,uSize;uniform vec3 uL,uLC,uAmb,uL2,uL2C;uniform float uBump,uFall,uShin,uSpec,uK;
void main(){
 float hl=texture2D(uH,v-vec2(uTex.x,0.)).r,hr=texture2D(uH,v+vec2(uTex.x,0.)).r,hu=texture2D(uH,v-vec2(0.,uTex.y)).r,hd=texture2D(uH,v+vec2(0.,uTex.y)).r;
 vec3 n=normalize(vec3((hl-hr)*uBump,(hu-hd)*uBump,1.));
 vec3 p=vec3(v*uSize*uK,0.);vec3 a=texture2D(uA,v).rgb;float fa=uFall*uK;
 vec3 L=uL*uK-p;float d=length(L.xy);L=normalize(L);float at=1./(1.+(d/fa)*(d/fa));
 float df=max(dot(n,L),0.);vec3 hv=normalize(L+vec3(0.,0.,1.));float sp=pow(max(dot(n,hv),0.),uShin)*uSpec*texture2D(uS,v).r;
 vec3 L2=uL2*uK-p;float d2=length(L2.xy);float f2=fa*.38;float at2=1./(1.+(d2/f2)*(d2/f2));float df2=max(dot(n,normalize(L2)),0.);
 gl_FragColor=vec4(a*(uAmb+uLC*df*at+uL2C*df2*at2)+uLC*sp*at,1.);}`;

type Uniformes = Record<
  'uA' | 'uH' | 'uS' | 'uTex' | 'uSize' | 'uL' | 'uLC' | 'uAmb' | 'uL2' | 'uL2C' | 'uBump' | 'uFall' | 'uShin' | 'uSpec' | 'uK',
  WebGLUniformLocation | null
>;

export interface TableGl {
  /** Charge les trois cartes peintes et dimensionne le rendu. */
  charger(cartes: { a: HTMLCanvasElement; h: HTMLCanvasElement; s: HTMLCanvasElement }, W: number, H: number): void;
  /** Un rendu, lumières en coordonnées de la scène (px CSS). */
  dessiner(lampe: { x: number; y: number; z: number }, siege: { x: number; y: number }): void;
  liberer(): void;
}

export function creerTableGl(canvas: HTMLCanvasElement): TableGl | null {
  const gl = canvas.getContext('webgl', {
    antialias: false,
    alpha: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    powerPreference: 'low-power',
  });
  if (!gl) return null;
  const shader = (type: number, source: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    return s;
  };
  let prog: WebGLProgram;
  try {
    prog = gl.createProgram()!;
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  } catch {
    return null;
  }
  gl.useProgram(prog);
  const tampon = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, tampon);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = Object.fromEntries(
    ['uA', 'uH', 'uS', 'uTex', 'uSize', 'uL', 'uLC', 'uAmb', 'uL2', 'uL2C', 'uBump', 'uFall', 'uShin', 'uSpec', 'uK'].map(
      (n) => [n, gl.getUniformLocation(prog, n)],
    ),
  ) as Uniformes;
  const textures = [0, 1, 2].map((i) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  });
  gl.uniform1i(U.uA, 0);
  gl.uniform1i(U.uH, 1);
  gl.uniform1i(U.uS, 2);
  let pret = false;

  return {
    charger(cartes, W, H) {
      [cartes.a, cartes.h, cartes.s].forEach((c, i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, textures[i]!);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = LUMIERE.echelleGl * dpr;
      canvas.width = Math.round(W * r);
      canvas.height = Math.round(H * r);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(U.uTex, 1.5 / cartes.h.width, 1.5 / cartes.h.height);
      gl.uniform2f(U.uSize, W, H);
      gl.uniform1f(U.uK, 1 / Math.max(W, H));
      gl.uniform3fv(U.uLC, LUMIERE.couleur);
      gl.uniform3fv(U.uAmb, LUMIERE.ambiante);
      gl.uniform3fv(U.uL2C, LUMIERE.couleurSiege);
      gl.uniform1f(U.uBump, LUMIERE.relief);
      gl.uniform1f(U.uFall, LUMIERE.chute(W, H));
      gl.uniform1f(U.uShin, LUMIERE.brillance);
      gl.uniform1f(U.uSpec, LUMIERE.speculaire);
      pret = true;
    },
    dessiner(lampe, siege) {
      if (!pret) return;
      gl.uniform3f(U.uL, lampe.x, lampe.y, lampe.z);
      gl.uniform3f(U.uL2, siege.x, siege.y, LUMIERE.hauteurSiege);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    liberer() {
      pret = false;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
