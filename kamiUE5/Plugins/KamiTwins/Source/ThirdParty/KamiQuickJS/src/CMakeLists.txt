# quickjs-ng v0.18.0 (github.com/quickjs-ng/quickjs, MIT, see LICENSE), the library alone, static, MSVC /MD:
# what KamiQuickJS.Build.cs links. Rebuilt by tools/build_quickjs.sh; the result is lib/Win64/kami_quickjs.lib.
cmake_minimum_required(VERSION 3.16)
project(kami_quickjs C)
set(CMAKE_C_STANDARD 11)
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreadedDLL")
add_library(kami_quickjs STATIC dtoa.c libregexp.c libunicode.c quickjs.c)
target_compile_definitions(kami_quickjs PRIVATE _GNU_SOURCE WIN32_LEAN_AND_MEAN _WIN32_WINNT=0x0601
  _CRT_SECURE_NO_WARNINGS _CRT_NONSTDC_NO_DEPRECATE)
if(MSVC)
  target_compile_options(kami_quickjs PRIVATE /experimental:c11atomics /O2 /W0)
endif()
