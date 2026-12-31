import { describe, expect, it } from "vitest";
import {
  ASTNode,
  Accessor,
  AccessorElements,
  Break,
  Comment,
  Conditional,
  Continue,
  Discard,
  DynamicElement,
  Expression,
  For,
  FunctionCall,
  FunctionDeclaration,
  FunctionParameter,
  Number as NumberNode,
  Operator,
  Program,
  Return,
  StaticElement,
  String as StringNode,
  StructDefinition,
  StructMember,
  Switch,
  SwitchCase,
  Ternary,
  Unary,
  Uniform,
  VariableDeclaration,
  Varying,
  While,
} from "../src/compat/addons/transpiler/AST.js";
import GLSLDecoder from "../src/compat/addons/transpiler/GLSLDecoder.js";
import Linker from "../src/compat/addons/transpiler/Linker.js";
import ShaderToyDecoder from "../src/compat/addons/transpiler/ShaderToyDecoder.js";
import TSLEncoder from "../src/compat/addons/transpiler/TSLEncoder.js";
import Transpiler from "../src/compat/addons/transpiler/Transpiler.js";
import {
  isBuiltinType,
  isExpression,
  isPrimitive,
  toFloatType,
} from "../src/compat/addons/transpiler/TranspilerUtils.js";
import WGSLEncoder from "../src/compat/addons/transpiler/WGSLEncoder.js";

describe("three/addons/transpiler/* compatibility modules", () => {
  it("classifies GLSL primitive/builtin types and float promotions in TranspilerUtils", () => {
    expect(isPrimitive("float")).toBe(true);
    expect(isPrimitive("int")).toBe(true);
    expect(isPrimitive("uint")).toBe(true);
    expect(isPrimitive("bool")).toBe(true);
    expect(isPrimitive("vec3")).toBe(false);

    expect(isBuiltinType("vec3")).toBe(true);
    expect(isBuiltinType("mat4")).toBe(true);
    expect(isBuiltinType("sampler2D")).toBe(true);
    expect(isBuiltinType("CustomStruct")).toBe(false);

    expect(toFloatType("int")).toBe("float");
    expect(toFloatType("ivec2")).toBe("vec2");
    expect(toFloatType("uvec3")).toBe("vec3");
    expect(toFloatType("bvec4")).toBe("vec4");
    expect(toFloatType("vec3")).toBe("vec3");

    expect(isExpression(new NumberNode("1.0"))).toBe(true);
    expect(
      isExpression(new Operator("+", new NumberNode("1"), new NumberNode("2"))),
    ).toBe(true);
    expect(isExpression(new Break())).toBe(false);
    expect(isExpression(null)).toBe(false);
  });

  it("constructs AST nodes with parent/program links and numeric/assignment classification", () => {
    const prog = new Program();
    const num = new NumberNode("3.5", "float");
    const str = new StringNode("hello");
    const acc = new Accessor("v");
    const elem = new AccessorElements(acc, [
      new StaticElement("x"),
      new DynamicElement(new NumberNode("0", "int")),
    ]);
    const unary = new Unary("-", num);
    const assign = new Operator("=", acc, unary);
    const add = new Operator("+", num, new NumberNode("1.0", "float"));
    const decl = new VariableDeclaration("float", "v", add);
    const expr = new Expression(assign);
    const tern = new Ternary(
      new Operator(">", acc, num),
      num,
      new NumberNode("0.0"),
    );
    const comment = new Comment("note");
    const uniform = new Uniform("float", "uTime");
    const varying = new Varying("vec2", "vUv");
    const structDef = new StructDefinition("Light", [
      new StructMember("vec3", "color"),
      new StructMember("float", "intensity"),
    ]);
    const fnDecl = new FunctionDeclaration(
      "vec3",
      "shade",
      [new FunctionParameter("vec3", "n", "in")],
      [
        new Conditional(
          new Operator(">", acc, num),
          [new Continue()],
          [new Break()],
        ),
        new Switch(acc, [
          new SwitchCase([new NumberNode("0", "int")], [new Discard()]),
        ]),
        new For(
          decl,
          new Operator("<", acc, num),
          new Unary("++", acc, true),
          [],
        ),
        new While(new Operator("<", acc, num), [], false),
        new Return(new FunctionCall("normalize", [acc])),
      ],
    );

    prog.body.push(comment, uniform, varying, structDef, decl, expr, fnDecl);
    for (const child of prog.body) child.initialize(prog);
    num.initialize(unary);
    unary.initialize(assign);
    assign.initialize(expr);

    expect(num).toBeInstanceOf(ASTNode);
    expect(num.getParent()).toBe(unary);
    expect(num.getProgram()).toBe(prog);
    expect(num.isNumericExpression()).toBe(true);
    expect(unary.isNumericExpression()).toBe(true);
    expect(unary.isAssignment()).toBe(false);
    expect(new Unary("++", acc).isAssignment()).toBe(true);
    expect(assign.isAssignment()).toBe(true);
    expect(add.isNumericExpression()).toBe(true);
    expect(add.getType()).toBe("float");
    expect(decl.isAssignment()).toBe(true);
    expect(str.value).toBe("hello");
    expect(elem.elements).toHaveLength(2);
    expect(tern.cond).toBeDefined();
    expect(fnDecl.params).toHaveLength(1);
    expect(new FunctionCall("vec3", [num]).getType()).toBe("vec3");
    expect(new FunctionCall("dot", [acc, acc]).getType()).toBe("float");
    expect(new FunctionCall("unknownFn", [num]).getType()).toBe("float");
    expect(new FunctionCall("emptyFn", []).getType()).toBeNull();
    expect(acc.getType()).toBeNull();
    expect(new ASTNode().getType()).toBeNull();
    expect(new ASTNode().hasAssignment()).toBe(false);
    expect(new ASTNode().isNumericExpression()).toBe(false);
    expect(expr.getType()).toBe("float");
    expect(expr.hasAssignment()).toBe(true);
    expect(unary.getType()).toBe("float");
    expect(new Unary("!", acc).getType()).toBe("bool");
    expect(unary.hasAssignment()).toBe(false);
    expect(assign.hasAssignment()).toBe(true);
    expect(new Operator("==", acc, num).getType()).toBe("bool");
    expect(elem.getType()).toBeNull();
    expect(new AccessorElements(acc, [new StaticElement("x")]).getType()).toBe(
      "float",
    );
    expect(new AccessorElements(acc, [new StaticElement("xy")]).getType()).toBe(
      "vec2",
    );
    expect(tern.getType()).toBe("float");
    expect(decl.getType()).toBe("float");
    expect(decl.hasAssignment()).toBe(true);
    expect(uniform.getType()).toBe("float");
    expect(varying.getType()).toBe("vec2");
    expect(structDef.members[0].getType()).toBe("vec3");
    expect(fnDecl.params[0].getType()).toBe("vec3");
    expect(fnDecl.getType()).toBe("vec3");
  });

  it("parses GLSL with preprocessor macros, structs, uniforms, control flow, and functions, and links scopes", () => {
    const glsl = `
      // Surface helper
      #define SCALE 2.0
      #define DOUBLE(x) ((x) * SCALE)
      #ifdef ENABLE_BOOST
      #define BOOST 1.5
      #else
      #define BOOST 1.0
      #endif

      struct MaterialInfo {
        vec3 albedo;
        float roughness;
      };

      uniform float uTime;
      varying vec2 vUv;

      float computeGain(in float x, out float doubled) {
        float acc = DOUBLE(x) * BOOST;
        if (acc > 1.0) {
          acc = 1.0;
        } else {
          acc += 0.1;
        }
        for (int i = 0; i < 3; i++) {
          if (i == 2) break;
          acc += 0.05;
        }
        while (acc < 0.0) {
          acc += 0.1;
        }
        do {
          acc += 0.0;
        } while (false);
        switch (1) {
          case 1:
            acc *= 1.0;
            break;
          default:
            discard;
        }
        doubled = acc * 2.0;
        return acc > 0.5 ? acc : 0.5;
      }
    `;

    const decoder = new GLSLDecoder();
    decoder.addPolyfill(
      "customHelper",
      "float customHelper(float a) { return a; }",
    );
    const program = decoder.parse(glsl);
    expect(program).toBeInstanceOf(Program);
    expect(program.body.length).toBeGreaterThanOrEqual(4);

    const linker = new Linker();
    linker.process(program);

    const tsl = new TSLEncoder().emit(program);
    expect(tsl).toContain("import {");
    expect(tsl).toContain("from 'three/tsl'");
    expect(tsl).toContain("computeGain");
    expect(tsl).toContain("uTime");
    expect(tsl).toContain("MaterialInfo");

    const wgsl = new WGSLEncoder().emit(program);
    expect(wgsl).toContain("struct MaterialInfo");
    expect(wgsl).toContain("albedo: vec3f");
    expect(wgsl).toContain("fn computeGain");
    expect(wgsl).toContain("f32");
  });

  it("transpiles GLSL and ShaderToy mainImage via Transpiler to both TSL and WGSL", () => {
    const shaderToy = `
      void mainImage(out vec4 fragColor, in vec2 fragCoord) {
        vec2 uv = fragCoord / iResolution.xy;
        vec3 col = 0.5 + 0.5 * cos(iTime + uv.xyx + vec3(0.0, 2.0, 4.0));
        fragColor = vec4(col, 1.0);
      }
    `;

    const toTsl = new Transpiler(new ShaderToyDecoder(), new TSLEncoder());
    const tslCode = toTsl.parse(shaderToy);
    expect(tslCode).toContain("mainImage");
    expect(tslCode).toContain("Fn(");
    expect(tslCode).toContain("vec4(");

    const toWgsl = new Transpiler(new ShaderToyDecoder(), new WGSLEncoder());
    const wgslCode = toWgsl.parse(shaderToy);
    expect(wgslCode).toContain("fn mainImage");
    expect(wgslCode).toContain("vec4f");

    const wgslEncoder = new WGSLEncoder();
    expect(wgslEncoder.getWgslType("float")).toBe("f32");
    expect(wgslEncoder.getWgslType("int")).toBe("i32");
    expect(wgslEncoder.getWgslType("uint")).toBe("u32");
    expect(wgslEncoder.getWgslType("vec2")).toBe("vec2f");
    expect(wgslEncoder.getWgslType("ivec3")).toBe("vec3i");
    expect(wgslEncoder.getWgslType("uvec4")).toBe("vec4u");
    expect(wgslEncoder.getWgslType("mat3")).toBe("mat3x3f");
    expect(wgslEncoder.getWgslType("mat4")).toBe("mat4x4f");
    expect(
      wgslEncoder.emitTextureAccess(
        new FunctionCall("texture2D", [
          new Accessor("tMap"),
          new Accessor("vUv"),
        ]),
      ),
    ).toContain("textureSample");
    expect(
      wgslEncoder.emitTextureAccess(
        new FunctionCall("textureLod", [
          new Accessor("tMap"),
          new Accessor("vUv"),
          new NumberNode("2.0", "float"),
        ]),
      ),
    ).toContain("textureSampleLevel");
    expect(wgslEncoder.emitExtraLine("x")).toBe("\n");
    expect(wgslEncoder.emitExtraLine("")).toBe("");
  });

  it("handles preprocessor #if/#elif/#undef, overloads, dynamic indexing, and variable-usage checks", () => {
    const glsl = `
      /* block comment */
      #define LEVEL 2
      #if LEVEL == 1
      #define GAIN 0.5
      #elif LEVEL == 2 && !defined(DISABLED)
      #define GAIN 2.5
      #else
      #define GAIN 1.0
      #endif
      #ifndef FALLBACK
      #define FALLBACK 0.25
      #endif
      #define TEMP 9
      #undef TEMP

      float helper(float x, float arr) {
        const float k = GAIN;
        float a = 1.0, b = FALLBACK;
        a = -a;
        --b;
        ++a;
        b--;
        if (!false) {
          a = arr[0];
        } else if (a == b) {
          a = k;
        }
        for (int i = 0; i < 4; i++) {
          if (i == 1) continue;
          a += float(i);
        }
        return a;
      }
    `;
    const decoder = new GLSLDecoder();
    expect(
      decoder.evaluateCondition(
        "defined(LEVEL) || 0",
        new Map([["LEVEL", { params: null, body: "2" }]]),
      ),
    ).toBe(true);
    expect(decoder.evaluateCondition("3 > 2")).toBe(true);
    expect(decoder.evaluateCondition("2 < 3")).toBe(true);
    expect(decoder.evaluateCondition("2 <= 2")).toBe(true);
    expect(decoder.evaluateCondition("2 >= 2")).toBe(true);
    expect(decoder.evaluateCondition("2 != 3")).toBe(true);
    expect(decoder.getTokenPosition()).toBe(0);
    expect(decoder.getTokensUntil(";")).toEqual([]);

    const prog = decoder.parse(glsl);
    const tslEncoder = new TSLEncoder();
    const tslOut = tslEncoder.emit(prog);
    expect(tslOut).toContain(".toConst()");
    expect(tslOut).toContain(".negate()");
    expect(tslOut).toContain(".decrementBefore()");
    expect(tslOut).toContain(".incrementBefore()");
    expect(tslOut).toContain(".decrement()");
    expect(tslOut).toContain(".element(");
    expect(tslOut).toContain(".ElseIf(");
    expect(tslOut).toContain("Continue()");
    expect(tslEncoder.emitExtraLine("x")).toBe("\n");
    expect(tslEncoder.emitExtraLine("")).toBe("");

    const fn = prog.body.find((n) => n instanceof FunctionDeclaration);
    expect(tslEncoder.isVariableUsed("a", fn.body)).toBe(true);
    expect(tslEncoder.isVariableUsed("unused_var", fn.body)).toBe(false);
    const overloaded = tslEncoder.emitOverloadingFunction("mixVal", [fn, fn]);
    expect(overloaded).toContain("overloadingFn");

    const wgslOut = new WGSLEncoder().emit(prog);
    expect(wgslOut).toContain("else if");
    expect(wgslOut).toContain("continue;");
    expect(wgslOut).toContain("arr[0]");
  });
});
