# AmiSynth CLAP plugin: the JSFX in ../jsfx run by the ysfx library and embedded in one .clap file.
#   cmake -S clap -B .cache/clap-build -DCMAKE_BUILD_TYPE=Release && cmake --build .cache/clap-build
cmake_minimum_required(VERSION 3.21)
project(amisynth_clap VERSION 0.1.0 LANGUAGES C CXX ASM)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
set(CMAKE_C_VISIBILITY_PRESET hidden)
set(CMAKE_CXX_VISIBILITY_PRESET hidden)
set(CMAKE_VISIBILITY_INLINES_HIDDEN ON)
if(MSVC)
  set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
endif()

include(FetchContent)
FetchContent_Declare(clap
  GIT_REPOSITORY https://github.com/free-audio/clap.git
  GIT_TAG 1.2.6)
# ysfx-s: the JSFX engine checked by `npm run test:ysfx-s`; only its Apache-2.0 library is used
# (no JUCE plugin, no graphics)
set(YSFX_PLUGIN OFF CACHE BOOL "" FORCE)
set(YSFX_GFX OFF CACHE BOOL "" FORCE)
set(YSFX_TOOLS OFF CACHE BOOL "" FORCE)
set(YSFX_TESTS OFF CACHE BOOL "" FORCE)
set(YSFX_SKIP_CHECKSUM ON CACHE BOOL "" FORCE)
FetchContent_Declare(ysfx
  GIT_REPOSITORY https://github.com/JoepVanlier/ysfx.git
  GIT_TAG 5c3452fee62583aa3d1b7e877d0c758c4024af89 # v0.0.47
  GIT_SUBMODULES thirdparty/dr_libs
  GIT_SUBMODULES_RECURSE OFF)
FetchContent_MakeAvailable(clap ysfx)

set(JSFX_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../jsfx")
set(JSFX_FILES
  "${JSFX_DIR}/AmiSynth Synth.jsfx"
  "${JSFX_DIR}/AmiSynth Physical.jsfx"
  "${JSFX_DIR}/AmiSynth Drums.jsfx"
  "${JSFX_DIR}/AmiSynth Tuning.jsfx"
  "${JSFX_DIR}/amisynth_lib.jsfx-inc"
  "${JSFX_DIR}/amisynth_meter.jsfx-inc"
  "${JSFX_DIR}/amisynth_modulation.jsfx-inc"
  "${JSFX_DIR}/AmiSynth Synth.jsfx.rpl"
  "${JSFX_DIR}/AmiSynth Physical.jsfx.rpl"
  "${JSFX_DIR}/AmiSynth Drums.jsfx.rpl")
set(EMBEDDED "${CMAKE_CURRENT_BINARY_DIR}/generated/amisynth_embedded.h")
list(JOIN JSFX_FILES "\n" JSFX_LIST)
file(WRITE "${CMAKE_CURRENT_BINARY_DIR}/generated/jsfx-files.txt" "${JSFX_LIST}\n")
add_custom_command(
  OUTPUT "${EMBEDDED}"
  COMMAND "${CMAKE_COMMAND}" "-DOUT=${EMBEDDED}" "-DLIST=${CMAKE_CURRENT_BINARY_DIR}/generated/jsfx-files.txt"
    "-DAUTOMATION=${JSFX_DIR}/generated/automation.json" -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/embed-jsfx.cmake"
  DEPENDS ${JSFX_FILES} "${JSFX_DIR}/generated/automation.json" "${CMAKE_CURRENT_SOURCE_DIR}/cmake/embed-jsfx.cmake"
  VERBATIM)

add_library(AmiSynth MODULE src/amisynth_clap.cpp "${EMBEDDED}")
target_include_directories(AmiSynth PRIVATE "${CMAKE_CURRENT_BINARY_DIR}/generated")
target_link_libraries(AmiSynth PRIVATE clap ysfx::ysfx)
target_compile_definitions(AmiSynth PRIVATE "AMISYNTH_VERSION=\"${PROJECT_VERSION}\"")
set_target_properties(AmiSynth PROPERTIES PREFIX "" SUFFIX ".clap")
if(APPLE)
  set_target_properties(AmiSynth PROPERTIES
    BUNDLE TRUE
    BUNDLE_EXTENSION clap
    MACOSX_BUNDLE_GUI_IDENTIFIER com.github.lenqth.amisynth
    MACOSX_BUNDLE_BUNDLE_NAME AmiSynth
    MACOSX_BUNDLE_BUNDLE_VERSION "${PROJECT_VERSION}"
    MACOSX_BUNDLE_SHORT_VERSION_STRING "${PROJECT_VERSION}"
    MACOSX_BUNDLE_INFO_PLIST "${CMAKE_CURRENT_SOURCE_DIR}/cmake/Info.plist.in")
  target_link_libraries(AmiSynth PRIVATE "-framework CoreFoundation")
elseif(UNIX)
  target_link_options(AmiSynth PRIVATE "-Wl,--no-undefined")
endif()

# offline host for the tests: loads the built .clap like a DAW does (see tests/jsfx.test.js)
add_executable(clap_render tools/clap_render.cpp)
target_link_libraries(clap_render PRIVATE clap ${CMAKE_DL_LIBS})
add_dependencies(clap_render AmiSynth)
add_executable(clap_check tools/clap_check.cpp)
target_link_libraries(clap_check PRIVATE clap ${CMAKE_DL_LIBS})
add_dependencies(clap_check AmiSynth)

# Native Modular instrument, included in AmiSynth.clap. Its catalog is shared with the Web editor.
find_program(NODE_EXECUTABLE node REQUIRED)
FetchContent_Declare(modular_json
  GIT_REPOSITORY https://github.com/nlohmann/json.git
  GIT_TAG 55f93686c01528224f448c19128836e7df245f72) # v3.12.0
set(JSON_BuildTests OFF CACHE BOOL "" FORCE)
FetchContent_MakeAvailable(modular_json)

set(MODULAR_CATALOG "${CMAKE_CURRENT_BINARY_DIR}/generated/modular_catalog.h")
set(MODULAR_GENERATOR "${CMAKE_CURRENT_SOURCE_DIR}/../scripts/gen-modular-clap.js")
set(MODULAR_WEB_DSP "${CMAKE_CURRENT_SOURCE_DIR}/../src/dsp/modular.js")
add_custom_command(
  OUTPUT "${MODULAR_CATALOG}"
  COMMAND "${NODE_EXECUTABLE}" "${MODULAR_GENERATOR}" "${MODULAR_CATALOG}"
  DEPENDS "${MODULAR_GENERATOR}" "${MODULAR_WEB_DSP}" "${CMAKE_CURRENT_SOURCE_DIR}/../src/dsp/phys.js"
  "${CMAKE_CURRENT_SOURCE_DIR}/../src/presets/modular-genres.js"
  "${CMAKE_CURRENT_SOURCE_DIR}/../src/presets/modular-drums.js"
  "${CMAKE_CURRENT_SOURCE_DIR}/../src/presets/modular-hits.js"
  "${CMAKE_CURRENT_SOURCE_DIR}/../src/presets/modular-fx.js"
  "${CMAKE_CURRENT_SOURCE_DIR}/../src/presets/modular-motion.js"
  "${CMAKE_CURRENT_SOURCE_DIR}/../src/presets/modular-traditional.js"
  "${CMAKE_CURRENT_SOURCE_DIR}/../src/presets/modular-acoustic.js"
  "${CMAKE_CURRENT_SOURCE_DIR}/../src/presets/modular.js" "${CMAKE_CURRENT_SOURCE_DIR}/../src/presets/synth.js" "${CMAKE_CURRENT_SOURCE_DIR}/../src/dsp/params.js"
  "${CMAKE_CURRENT_SOURCE_DIR}/../src/dsp/drums.js"
  "${CMAKE_CURRENT_SOURCE_DIR}/../src/dsp/wavetable.js"
  VERBATIM)

target_sources(AmiSynth PRIVATE src/modular_clap.cpp "${MODULAR_CATALOG}")
target_link_libraries(AmiSynth PRIVATE nlohmann_json::nlohmann_json)

if(WIN32)
  # Reuse the Web rack in an offline WebView2 editor; no server or external assets.
  # Use WebView2's asynchronous API directly. A synchronous webview constructor
  # pumps the host's message queue inside clap.gui.create and can re-enter its UI.
  FetchContent_Declare(microsoft_web_webview2
    URL https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/1.0.1150.38
    URL_HASH SHA256=921c004bd1764b585496b2eb3eec0a59a9a98e698246f1d9a3f1c08d1d84ebd5)
  FetchContent_MakeAvailable(microsoft_web_webview2)
  if(CMAKE_VS_PLATFORM_NAME STREQUAL "ARM64" OR CMAKE_SYSTEM_PROCESSOR MATCHES "^(ARM64|aarch64)$")
    set(WEBVIEW2_ARCH arm64)
  elseif(CMAKE_SIZEOF_VOID_P EQUAL 8)
    set(WEBVIEW2_ARCH x64)
  else()
    set(WEBVIEW2_ARCH x86)
  endif()
  set(MODULAR_EDITOR "${CMAKE_CURRENT_BINARY_DIR}/generated/modular_editor_html.h")
  file(GLOB_RECURSE MODULAR_EDITOR_SOURCES CONFIGURE_DEPENDS
    "${CMAKE_CURRENT_SOURCE_DIR}/editor/*")
  add_custom_command(
    OUTPUT "${MODULAR_EDITOR}"
    COMMAND "${NODE_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/../scripts/gen-modular-editor.js" "${MODULAR_EDITOR}"
    DEPENDS ${MODULAR_EDITOR_SOURCES}
      "${CMAKE_CURRENT_SOURCE_DIR}/../scripts/gen-modular-editor.js"
      "${CMAKE_CURRENT_SOURCE_DIR}/../src/ui/ModularRack.svelte"
      "${CMAKE_CURRENT_SOURCE_DIR}/../src/lib/modular-preview.js"
      "${CMAKE_CURRENT_SOURCE_DIR}/../src/lib/loudness.js"
      "${CMAKE_CURRENT_SOURCE_DIR}/../src/dsp/modular.js"
      "${CMAKE_CURRENT_SOURCE_DIR}/../src/dsp/phys.js"
      "${CMAKE_CURRENT_SOURCE_DIR}/../src/dsp/drums.js"
      "${CMAKE_CURRENT_SOURCE_DIR}/../src/dsp/wavetable.js"
      "${CMAKE_CURRENT_SOURCE_DIR}/../src/presets/modular-genres.js"
      "${CMAKE_CURRENT_SOURCE_DIR}/../src/presets/modular-drums.js"
      "${CMAKE_CURRENT_SOURCE_DIR}/../src/presets/modular-hits.js"
      "${CMAKE_CURRENT_SOURCE_DIR}/../src/presets/modular-fx.js"
      "${CMAKE_CURRENT_SOURCE_DIR}/../src/presets/modular-motion.js"
      "${CMAKE_CURRENT_SOURCE_DIR}/../src/presets/modular-traditional.js"
      "${CMAKE_CURRENT_SOURCE_DIR}/../src/presets/modular-acoustic.js"
      "${CMAKE_CURRENT_SOURCE_DIR}/../src/presets/modular.js"
      "${CMAKE_CURRENT_SOURCE_DIR}/../src/presets/synth.js"
      "${CMAKE_CURRENT_SOURCE_DIR}/../src/dsp/params.js"
      "${CMAKE_CURRENT_SOURCE_DIR}/../src/app.css"
      "${CMAKE_CURRENT_SOURCE_DIR}/../package-lock.json"
    VERBATIM)
  add_library(modular_editor OBJECT src/modular_editor_win.cpp "${MODULAR_EDITOR}")
  target_include_directories(modular_editor PRIVATE "${CMAKE_CURRENT_BINARY_DIR}/generated"
    "${microsoft_web_webview2_SOURCE_DIR}/build/native/include")
  target_link_libraries(modular_editor PUBLIC clap nlohmann_json::nlohmann_json
    "${microsoft_web_webview2_SOURCE_DIR}/build/native/${WEBVIEW2_ARCH}/WebView2LoaderStatic.lib"
    comctl32 ole32 oleaut32 shlwapi shell32 advapi32 user32 version)
  if(MSVC)
    target_compile_options(modular_editor PRIVATE /utf-8)
  endif()
  target_link_libraries(AmiSynth PRIVATE modular_editor)
endif()

add_executable(modular_edit_check tools/modular_edit_check.cpp)
target_include_directories(modular_edit_check PRIVATE "${CMAKE_CURRENT_BINARY_DIR}/generated")
target_compile_definitions(modular_edit_check PRIVATE "AMISYNTH_VERSION=\"${PROJECT_VERSION}\"")
target_link_libraries(modular_edit_check PRIVATE clap nlohmann_json::nlohmann_json)
add_dependencies(modular_edit_check AmiSynth)
if(WIN32)
  target_link_libraries(modular_edit_check PRIVATE modular_editor)
endif()

# Native engine renders for the Web/native comparison in tests/modular-clap.test.js.
add_executable(modular_render tools/modular_render.cpp "${MODULAR_CATALOG}")
target_include_directories(modular_render PRIVATE "${CMAKE_CURRENT_BINARY_DIR}/generated")
target_link_libraries(modular_render PRIVATE nlohmann_json::nlohmann_json)

add_executable(modular_check tools/modular_check.cpp)
target_link_libraries(modular_check PRIVATE clap ${CMAKE_DL_LIBS})
add_dependencies(modular_check AmiSynth)
