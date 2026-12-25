// Only this translation unit sees the substituted type. No upstream source is edited.
#include "modules/gdscript/gdscript_compiler.h"
#include "modules/gdscript/gdscript_byte_codegen.h"
#include "trace_generator.h"
#define GDScriptByteCodeGenerator GDMiniTraceGenerator
#include "modules/gdscript/gdscript_compiler.cpp"
#undef GDScriptByteCodeGenerator
