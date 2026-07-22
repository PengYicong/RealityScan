// © 2026 Epic Games, Inc. RealityScan® is a trademark of Epic Games, Inc.
// WebGL renderer for extraction-profile footprints over equirectangular previews.

"use strict";

export const VIEW_MASK_COLORS = [
    "#ff5c5c", // front
    "#32b66c", // right
    "#8b6cff", // back
    "#f0a12b", // left
    "#27a9cf", // up
    "#e052a0", // down
];

const MASK_VERT_SHADER = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;

void main() {
    v_uv = a_pos * 0.5 + 0.5;
    gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const MASK_FRAG_SHADER = `#version 300 es
precision highp float;

uniform vec3 u_cameraRight;
uniform vec3 u_cameraUp;
uniform vec3 u_cameraForward;
uniform float u_tanHalfHorizontal;
uniform float u_tanHalfVertical;
uniform vec4 u_color;

in vec2 v_uv;
out vec4 fragColor;

const float PI = 3.14159265358979323846;

void main() {
    // Reconstruct the sphere direction represented by this equirectangular pixel.
    float longitude = (v_uv.x - 0.5) * 2.0 * PI;
    float latitude = (v_uv.y - 0.5) * PI;
    float cosLatitude = cos(latitude);
    vec3 worldDirection = vec3(
        sin(longitude) * cosLatitude,
        sin(latitude),
        cos(longitude) * cosLatitude
    );

    // Transform the sphere direction into the extraction camera's local space.
    vec3 cameraDirection = vec3(
        dot(worldDirection, u_cameraRight),
        dot(worldDirection, u_cameraUp),
        dot(worldDirection, u_cameraForward)
    );
    if (cameraDirection.z <= 0.0) discard;

    vec2 projected = abs(cameraDirection.xy / cameraDirection.z);
    vec2 footprint = vec2(
        projected.x / u_tanHalfHorizontal,
        projected.y / u_tanHalfVertical
    );
    float edgeCoordinate = max(footprint.x, footprint.y);
    if (edgeCoordinate > 1.0) discard;

    // Strengthen a narrow band at the frustum edge while keeping the interior
    // translucent. fwidth keeps the outline close to one display pixel.
    float edgeWidth = max(fwidth(edgeCoordinate) * 1.6, 0.0015);
    float outline = smoothstep(1.0 - edgeWidth, 1.0, edgeCoordinate);
    float alpha = mix(u_color.a, min(0.9, u_color.a * 3.1), outline);

    // The canvas uses premultiplied alpha for correct compositing over video.
    fragColor = vec4(u_color.rgb * alpha, alpha);
}
`;

export class EquirectViewOverlay {
    constructor(canvas) {
        this.canvas = canvas;
        this.gl = canvas.getContext("webgl2", {
            alpha: true,
            antialias: true,
            premultipliedAlpha: true,
        });
        if (!this.gl) {
            throw new Error("WebGL2 is required to visualize extraction view masks.");
        }

        const gl = this.gl;
        this.program = this._buildProgram(MASK_VERT_SHADER, MASK_FRAG_SHADER);
        this.uCameraRight = gl.getUniformLocation(this.program, "u_cameraRight");
        this.uCameraUp = gl.getUniformLocation(this.program, "u_cameraUp");
        this.uCameraForward = gl.getUniformLocation(this.program, "u_cameraForward");
        this.uTanHalfHorizontal = gl.getUniformLocation(this.program, "u_tanHalfHorizontal");
        this.uTanHalfVertical = gl.getUniformLocation(this.program, "u_tanHalfVertical");
        this.uColor = gl.getUniformLocation(this.program, "u_color");

        this.vao = gl.createVertexArray();
        gl.bindVertexArray(this.vao);
        const quad = new Float32Array([
            -1, -1, 1, -1, -1, 1,
            -1, 1, 1, -1, 1, 1,
        ]);
        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
        const position = gl.getAttribLocation(this.program, "a_pos");
        gl.enableVertexAttribArray(position);
        gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
        gl.bindVertexArray(null);

        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }

    _buildProgram(vertexSource, fragmentSource) {
        const gl = this.gl;
        const compile = (type, source) => {
            const shader = gl.createShader(type);
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
                throw new Error(`Mask shader compile failed:\n${gl.getShaderInfoLog(shader)}`);
            }
            return shader;
        };

        const program = gl.createProgram();
        gl.attachShader(program, compile(gl.VERTEX_SHADER, vertexSource));
        gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            throw new Error(`Mask shader link failed:\n${gl.getProgramInfoLog(program)}`);
        }
        return program;
    }

    _resizeToDisplaySize() {
        const rect = this.canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        const width = Math.max(2, Math.round(rect.width * pixelRatio));
        const height = Math.max(2, Math.round(rect.height * pixelRatio));
        if (this.canvas.width !== width) this.canvas.width = width;
        if (this.canvas.height !== height) this.canvas.height = height;
        return true;
    }

    _cameraBasis(view) {
        const yaw = (view.yaw || 0) * Math.PI / 180;
        const pitch = (view.pitch || 0) * Math.PI / 180;
        const roll = (view.roll || 0) * Math.PI / 180;
        const sinYaw = Math.sin(yaw);
        const cosYaw = Math.cos(yaw);
        const sinPitch = Math.sin(pitch);
        const cosPitch = Math.cos(pitch);

        const forward = [
            sinYaw * cosPitch,
            sinPitch,
            cosYaw * cosPitch,
        ];
        const baseRight = [cosYaw, 0, -sinYaw];
        const baseUp = [
            -sinYaw * sinPitch,
            cosPitch,
            -cosYaw * sinPitch,
        ];
        const cosRoll = Math.cos(roll);
        const sinRoll = Math.sin(roll);
        const right = baseRight.map((value, index) =>
            value * cosRoll + baseUp[index] * sinRoll
        );
        const up = baseUp.map((value, index) =>
            -baseRight[index] * sinRoll + value * cosRoll
        );
        return { right, up, forward };
    }

    _rgbFromHex(hex) {
        const value = parseInt(hex.replace("#", ""), 16);
        return [
            ((value >> 16) & 255) / 255,
            ((value >> 8) & 255) / 255,
            (value & 255) / 255,
        ];
    }

    clear() {
        const gl = this.gl;
        gl.viewport(0, 0, this.canvas.width, this.canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
    }

    render(profile) {
        if (!profile || !Array.isArray(profile.views)) {
            throw new Error("An extraction profile is required to render view masks.");
        }
        if (!this._resizeToDisplaySize()) return;

        const gl = this.gl;
        const horizontalFov = profile.horizontalFov || 90;
        const aspectRatio = profile.aspectRatio || 1;
        const tanHalfHorizontal = Math.tan(horizontalFov * Math.PI / 360);
        const tanHalfVertical = tanHalfHorizontal / aspectRatio;

        gl.viewport(0, 0, this.canvas.width, this.canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(this.program);
        gl.bindVertexArray(this.vao);
        gl.uniform1f(this.uTanHalfHorizontal, tanHalfHorizontal);
        gl.uniform1f(this.uTanHalfVertical, tanHalfVertical);

        for (const view of profile.views) {
            const basis = this._cameraBasis(view);
            const color = this._rgbFromHex(view.color || "#2c6df1");
            gl.uniform3fv(this.uCameraRight, basis.right);
            gl.uniform3fv(this.uCameraUp, basis.up);
            gl.uniform3fv(this.uCameraForward, basis.forward);
            gl.uniform4f(this.uColor, color[0], color[1], color[2], 0.22);
            gl.drawArrays(gl.TRIANGLES, 0, 6);
        }

        gl.bindVertexArray(null);
    }
}
