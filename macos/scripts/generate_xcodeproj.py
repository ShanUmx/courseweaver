#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Generate a clean, deterministic Apple Xcode project (macos/CourseWeaver.xcodeproj)."""
import hashlib
import os

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MACOS_DIR = os.path.join(ROOT, "macos")
PROJ_DIR = os.path.join(MACOS_DIR, "CourseWeaver.xcodeproj")
SCHEME_DIR = os.path.join(PROJ_DIR, "xcshareddata", "xcschemes")
os.makedirs(SCHEME_DIR, exist_ok=True)


def uid(seed: str) -> str:
    return hashlib.sha1(("CW_XCODE_" + seed).encode("utf-8")).hexdigest()[:24].upper()


GROUPS = [
    ("App", [
        "AppDelegate.swift",
        "MainMenuBuilder.swift",
        "main.swift",
    ]),
    ("Windowing", [
        "CourseWeaverWebView.swift",
        "WindowCoordinator.swift",
        "WorkbenchWindowController.swift",
    ]),
    ("Bridge", [
        "AssetResolverService.swift",
        "FileWatcherService.swift",
        "LocalHTTPBridgeServer.swift",
        "MCPClientInstaller.swift",
        "ScreenshotService.swift",
        "WebBridgeRouter.swift",
    ]),
    ("Storage", [
        "AutosaveStore.swift",
        "DataDirectoryStore.swift",
        "RecentFilesStore.swift",
        "WindowNumberAllocator.swift",
    ]),
    ("Utilities", [
        "HTMLDecoder.swift",
        "JSONHelpers.swift",
    ]),
]


def build_pbxproj() -> str:
    project_id = uid("project")
    main_group_id = uid("main_group")
    src_group_id = uid("src_group")
    products_group_id = uid("products_group")
    resources_group_id = uid("resources_group")
    app_product_id = uid("app_product")
    target_id = uid("target_app")
    sources_phase_id = uid("phase_sources")
    frameworks_phase_id = uid("phase_frameworks")
    resources_phase_id = uid("phase_resources")
    bundle_script_phase_id = uid("phase_bundle_web_mcp")
    proj_cfg_list_id = uid("proj_cfg_list")
    proj_debug_id = uid("proj_cfg_debug")
    proj_release_id = uid("proj_cfg_release")
    target_cfg_list_id = uid("target_cfg_list")
    target_debug_id = uid("target_cfg_debug")
    target_release_id = uid("target_cfg_release")

    info_plist_ref = uid("file_Info.plist")
    entitlements_ref = uid("file_CourseWeaver.entitlements")
    assets_ref = uid("file_Assets.xcassets")
    assets_build_id = uid("build_Assets.xcassets")
    icns_ref = uid("file_AppIcon.icns")
    icns_build_id = uid("build_AppIcon.icns")

    build_files = []
    file_refs = []
    source_build_ids = []
    subgroup_blocks = []
    src_group_children = []

    for gname, files in GROUPS:
        gid = uid("group_" + gname)
        src_group_children.append(f"\t\t\t\t{gid} /* {gname} */,")
        g_children = []
        for fname in files:
            rel = f"{gname}/{fname}"
            fref = uid("file_" + rel)
            bref = uid("build_" + rel)
            file_refs.append(
                f"\t\t{fref} /* {fname} */ = {{isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = {fname}; sourceTree = \"<group>\"; }};"
            )
            build_files.append(
                f"\t\t{bref} /* {fname} in Sources */ = {{isa = PBXBuildFile; fileRef = {fref} /* {fname} */; }};"
            )
            source_build_ids.append(f"\t\t\t\t{bref} /* {fname} in Sources */,")
            g_children.append(f"\t\t\t\t{fref} /* {fname} */,")
        subgroup_blocks.append(
            f"\t\t{gid} /* {gname} */ = {{\n"
            f"\t\t\tisa = PBXGroup;\n"
            f"\t\t\tchildren = (\n" + "\n".join(g_children) + "\n"
            f"\t\t\t);\n"
            f"\t\t\tpath = {gname};\n"
            f"\t\t\tsourceTree = \"<group>\";\n"
            f"\t\t}};"
        )

    # Extra non-Swift files
    file_refs.extend([
        f"\t\t{app_product_id} /* CourseWeaver.app */ = {{isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = CourseWeaver.app; sourceTree = BUILT_PRODUCTS_DIR; }};",
        f"\t\t{info_plist_ref} /* Info.plist */ = {{isa = PBXFileReference; lastKnownFileType = text.plist.xml; path = Info.plist; sourceTree = \"<group>\"; }};",
        f"\t\t{entitlements_ref} /* CourseWeaver.entitlements */ = {{isa = PBXFileReference; lastKnownFileType = text.plist.entitlements; path = CourseWeaver.entitlements; sourceTree = \"<group>\"; }};",
        f"\t\t{assets_ref} /* Assets.xcassets */ = {{isa = PBXFileReference; lastKnownFileType = folder.assetcatalog; path = Assets.xcassets; sourceTree = \"<group>\"; }};",
        f"\t\t{icns_ref} /* AppIcon.icns */ = {{isa = PBXFileReference; lastKnownFileType = image.icns; path = AppIcon.icns; sourceTree = \"<group>\"; }};",
    ])
    build_files.extend([
        f"\t\t{assets_build_id} /* Assets.xcassets in Resources */ = {{isa = PBXBuildFile; fileRef = {assets_ref} /* Assets.xcassets */; }};",
        f"\t\t{icns_build_id} /* AppIcon.icns in Resources */ = {{isa = PBXBuildFile; fileRef = {icns_ref} /* AppIcon.icns */; }};",
    ])

    bundle_script = (
        "set -euo pipefail\\n"
        "REPO_ROOT=\\\"${SRCROOT}/..\\\"\\n"
        "if [ ! -f \\\"${REPO_ROOT}/build/app.html\\\" ]; then\\n"
        "  /usr/bin/python3 \\\"${REPO_ROOT}/shell/prepare_assets.py\\\" --html-only\\n"
        "fi\\n"
        "RES_DIR=\\\"${BUILT_PRODUCTS_DIR}/${UNLOCALIZED_RESOURCES_FOLDER_PATH}\\\"\\n"
        "mkdir -p \\\"${RES_DIR}/web\\\" \\\"${RES_DIR}/mcp\\\"\\n"
        "cp -f \\\"${REPO_ROOT}/build/app.html\\\" \\\"${RES_DIR}/web/app.html\\\"\\n"
        "cp -f \\\"${REPO_ROOT}/mcp/courseware_workbench_mcp.js\\\" \\\"${RES_DIR}/mcp/courseware_workbench_mcp.js\\\"\\n"
    )

    pbx = f"""// !$*UTF8*$!
{{
	archiveVersion = 1;
	classes = {{
	}};
	objectVersion = 56;
	objects = {{

/* Begin PBXBuildFile section */
{chr(10).join(build_files)}
/* End PBXBuildFile section */

/* Begin PBXFileReference section */
{chr(10).join(file_refs)}
/* End PBXFileReference section */

/* Begin PBXFrameworksBuildPhase section */
		{frameworks_phase_id} /* Frameworks */ = {{
			isa = PBXFrameworksBuildPhase;
			buildActionMask = 2147483647;
			files = (
			);
			runOnlyForDeploymentPostprocessing = 0;
		}};
/* End PBXFrameworksBuildPhase section */

/* Begin PBXGroup section */
		{main_group_id} = {{
			isa = PBXGroup;
			children = (
				{src_group_id} /* CourseWeaver */,
				{products_group_id} /* Products */,
			);
			sourceTree = "<group>";
		}};
		{products_group_id} /* Products */ = {{
			isa = PBXGroup;
			children = (
				{app_product_id} /* CourseWeaver.app */,
			);
			name = Products;
			sourceTree = "<group>";
		}};
		{src_group_id} /* CourseWeaver */ = {{
			isa = PBXGroup;
			children = (
{chr(10).join(src_group_children)}
				{resources_group_id} /* Resources */,
				{assets_ref} /* Assets.xcassets */,
				{info_plist_ref} /* Info.plist */,
				{entitlements_ref} /* CourseWeaver.entitlements */,
			);
			path = CourseWeaver;
			sourceTree = "<group>";
		}};
		{resources_group_id} /* Resources */ = {{
			isa = PBXGroup;
			children = (
				{icns_ref} /* AppIcon.icns */,
			);
			path = Resources;
			sourceTree = "<group>";
		}};
{chr(10).join(subgroup_blocks)}
/* End PBXGroup section */

/* Begin PBXNativeTarget section */
		{target_id} /* CourseWeaver */ = {{
			isa = PBXNativeTarget;
			buildConfigurationList = {target_cfg_list_id} /* Build configuration list for PBXNativeTarget "CourseWeaver" */;
			buildPhases = (
				{sources_phase_id} /* Sources */,
				{frameworks_phase_id} /* Frameworks */,
				{resources_phase_id} /* Resources */,
				{bundle_script_phase_id} /* Copy Web & MCP Bundle Resources */,
			);
			buildRules = (
			);
			dependencies = (
			);
			name = CourseWeaver;
			productName = CourseWeaver;
			productReference = {app_product_id} /* CourseWeaver.app */;
			productType = "com.apple.product-type.application";
		}};
/* End PBXNativeTarget section */

/* Begin PBXProject section */
		{project_id} /* Project object */ = {{
			isa = PBXProject;
			attributes = {{
				BuildIndependentTargetsInParallel = 1;
				LastSwiftUpdateCheck = 1600;
				LastUpgradeCheck = 1600;
				TargetAttributes = {{
					{target_id} = {{
						CreatedOnToolsVersion = 16.0;
					}};
				}};
			}};
			buildConfigurationList = {proj_cfg_list_id} /* Build configuration list for PBXProject "CourseWeaver" */;
			compatibilityVersion = "Xcode 14.0";
			developmentRegion = zh-Hans;
			hasScannedForEncodings = 0;
			knownRegions = (
				en,
				zh-Hans,
				Base,
			);
			mainGroup = {main_group_id};
			productRefGroup = {products_group_id} /* Products */;
			projectDirPath = "";
			projectRoot = "";
			targets = (
				{target_id} /* CourseWeaver */,
			);
		}};
/* End PBXProject section */

/* Begin PBXResourcesBuildPhase section */
		{resources_phase_id} /* Resources */ = {{
			isa = PBXResourcesBuildPhase;
			buildActionMask = 2147483647;
			files = (
				{assets_build_id} /* Assets.xcassets in Resources */,
				{icns_build_id} /* AppIcon.icns in Resources */,
			);
			runOnlyForDeploymentPostprocessing = 0;
		}};
/* End PBXResourcesBuildPhase section */

/* Begin PBXShellScriptBuildPhase section */
		{bundle_script_phase_id} /* Copy Web & MCP Bundle Resources */ = {{
			isa = PBXShellScriptBuildPhase;
			alwaysOutOfDate = 1;
			buildActionMask = 2147483647;
			files = (
			);
			inputFileListPaths = (
			);
			inputPaths = (
			);
			name = "Copy Web & MCP Bundle Resources";
			outputFileListPaths = (
			);
			outputPaths = (
			);
			runOnlyForDeploymentPostprocessing = 0;
			shellPath = /bin/bash;
			shellScript = "{bundle_script}";
		}};
/* End PBXShellScriptBuildPhase section */

/* Begin PBXSourcesBuildPhase section */
		{sources_phase_id} /* Sources */ = {{
			isa = PBXSourcesBuildPhase;
			buildActionMask = 2147483647;
			files = (
{chr(10).join(source_build_ids)}
			);
			runOnlyForDeploymentPostprocessing = 0;
		}};
/* End PBXSourcesBuildPhase section */

/* Begin XCBuildConfiguration section */
		{proj_debug_id} /* Debug */ = {{
			isa = XCBuildConfiguration;
			buildSettings = {{
				ALWAYS_SEARCH_USER_PATHS = NO;
				CLANG_ENABLE_MODULES = YES;
				CLANG_ENABLE_OBJC_ARC = YES;
				COPY_PHASE_STRIP = NO;
				DEBUG_INFORMATION_FORMAT = dwarf;
				ENABLE_STRICT_OBJC_MSGSEND = YES;
				GCC_OPTIMIZATION_LEVEL = 0;
				MACOSX_DEPLOYMENT_TARGET = 13.0;
				ONLY_ACTIVE_ARCH = YES;
				SDKROOT = macosx;
				SWIFT_ACTIVE_COMPILATION_CONDITIONS = DEBUG;
				SWIFT_OPTIMIZATION_LEVEL = "-Onone";
				SWIFT_VERSION = 5.0;
			}};
			name = Debug;
		}};
		{proj_release_id} /* Release */ = {{
			isa = XCBuildConfiguration;
			buildSettings = {{
				ALWAYS_SEARCH_USER_PATHS = NO;
				ARCHS = "arm64 x86_64";
				CLANG_ENABLE_MODULES = YES;
				CLANG_ENABLE_OBJC_ARC = YES;
				COPY_PHASE_STRIP = NO;
				DEBUG_INFORMATION_FORMAT = "dwarf-with-dsym";
				ENABLE_NS_ASSERTIONS = NO;
				ENABLE_STRICT_OBJC_MSGSEND = YES;
				MACOSX_DEPLOYMENT_TARGET = 13.0;
				ONLY_ACTIVE_ARCH = NO;
				SDKROOT = macosx;
				SWIFT_COMPILATION_MODE = wholemodule;
				SWIFT_OPTIMIZATION_LEVEL = "-O";
				SWIFT_VERSION = 5.0;
			}};
			name = Release;
		}};
		{target_debug_id} /* Debug */ = {{
			isa = XCBuildConfiguration;
			buildSettings = {{
				ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;
				CODE_SIGN_ENTITLEMENTS = CourseWeaver/CourseWeaver.entitlements;
				CODE_SIGN_IDENTITY = "-";
				CODE_SIGN_STYLE = Manual;
				COMBINE_HIDPI_IMAGES = YES;
				CURRENT_PROJECT_VERSION = 186;
				DEVELOPMENT_TEAM = "";
				ENABLE_HARDENED_RUNTIME = YES;
				GENERATE_INFOPLIST_FILE = NO;
				INFOPLIST_FILE = CourseWeaver/Info.plist;
				LD_RUNPATH_SEARCH_PATHS = (
					"$(inherited)",
					"@executable_path/../Frameworks",
				);
				MARKETING_VERSION = 1.8.6;
				PRODUCT_BUNDLE_IDENTIFIER = io.github.shanumx.courseweaver;
				PRODUCT_NAME = "$(TARGET_NAME)";
				SWIFT_EMIT_LOC_STRINGS = NO;
			}};
			name = Debug;
		}};
		{target_release_id} /* Release */ = {{
			isa = XCBuildConfiguration;
			buildSettings = {{
				ARCHS = "arm64 x86_64";
				ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;
				CODE_SIGN_ENTITLEMENTS = CourseWeaver/CourseWeaver.entitlements;
				CODE_SIGN_IDENTITY = "-";
				CODE_SIGN_STYLE = Manual;
				COMBINE_HIDPI_IMAGES = YES;
				CURRENT_PROJECT_VERSION = 186;
				DEVELOPMENT_TEAM = "";
				ENABLE_HARDENED_RUNTIME = YES;
				GENERATE_INFOPLIST_FILE = NO;
				INFOPLIST_FILE = CourseWeaver/Info.plist;
				LD_RUNPATH_SEARCH_PATHS = (
					"$(inherited)",
					"@executable_path/../Frameworks",
				);
				MARKETING_VERSION = 1.8.6;
				ONLY_ACTIVE_ARCH = NO;
				PRODUCT_BUNDLE_IDENTIFIER = io.github.shanumx.courseweaver;
				PRODUCT_NAME = "$(TARGET_NAME)";
				SWIFT_EMIT_LOC_STRINGS = NO;
			}};
			name = Release;
		}};
/* End XCBuildConfiguration section */

/* Begin XCConfigurationList section */
		{proj_cfg_list_id} /* Build configuration list for PBXProject "CourseWeaver" */ = {{
			isa = XCConfigurationList;
			buildConfigurations = (
				{proj_debug_id} /* Debug */,
				{proj_release_id} /* Release */,
			);
			defaultConfigurationIsVisible = 0;
			defaultConfigurationName = Release;
		}};
		{target_cfg_list_id} /* Build configuration list for PBXNativeTarget "CourseWeaver" */ = {{
			isa = XCConfigurationList;
			buildConfigurations = (
				{target_debug_id} /* Debug */,
				{target_release_id} /* Release */,
			);
			defaultConfigurationIsVisible = 0;
			defaultConfigurationName = Release;
		}};
/* End XCConfigurationList section */
	}};
	rootObject = {project_id} /* Project object */;
}}
"""
    return pbx


def build_xcscheme() -> str:
    target_id = uid("target_app")
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<Scheme
   LastUpgradeVersion = "1600"
   version = "1.7">
   <BuildAction
      parallelizeBuildables = "YES"
      buildImplicitDependencies = "YES">
      <BuildActionEntries>
         <BuildActionEntry
            buildForTesting = "YES"
            buildForRunning = "YES"
            buildForProfiling = "YES"
            buildForArchiving = "YES"
            buildForAnalyzing = "YES">
            <BuildableReference
               BuildableIdentifier = "primary"
               BlueprintIdentifier = "{target_id}"
               BuildableName = "CourseWeaver.app"
               BlueprintName = "CourseWeaver"
               ReferencedContainer = "container:CourseWeaver.xcodeproj">
            </BuildableReference>
         </BuildActionEntry>
      </BuildActionEntries>
   </BuildAction>
   <LaunchAction
      buildConfiguration = "Debug"
      selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB"
      selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB"
      launchStyle = "0"
      useCustomWorkingDirectory = "NO"
      ignoresPersistentStateOnLaunch = "NO"
      debugDocumentVersioning = "YES"
      debugServiceExtension = "internal"
      allowLocationSimulation = "YES">
      <BuildableProductRunnable
         runnableDebuggingMode = "0">
         <BuildableReference
            BuildableIdentifier = "primary"
            BlueprintIdentifier = "{target_id}"
            BuildableName = "CourseWeaver.app"
            BlueprintName = "CourseWeaver"
            ReferencedContainer = "container:CourseWeaver.xcodeproj">
         </BuildableReference>
      </BuildableProductRunnable>
   </LaunchAction>
   <ArchiveAction
      buildConfiguration = "Release"
      revealArchiveInOrganizer = "YES">
   </ArchiveAction>
</Scheme>
"""


def main():
    os.makedirs(PROJ_DIR, exist_ok=True)
    with open(os.path.join(PROJ_DIR, "project.pbxproj"), "w", encoding="utf-8") as f:
        f.write(build_pbxproj())
    with open(os.path.join(SCHEME_DIR, "CourseWeaver.xcscheme"), "w", encoding="utf-8") as f:
        f.write(build_xcscheme())
    print(f"Generated {PROJ_DIR}")


if __name__ == "__main__":
    main()
