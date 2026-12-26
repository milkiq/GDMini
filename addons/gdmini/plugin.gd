@tool
extends EditorPlugin

const Platform = preload("res://addons/gdmini/platform.gd")
const Workbench = preload("res://addons/gdmini/workbench.gd")
const MENU := "GDMini · 小游戏构建台"

var target: EditorExportPlatformExtension
var spatial_target: EditorExportPlatformExtension
var workbench: Window
var toolbar_button: Button

func _enter_tree():
    target = Platform.new()
    add_export_platform(target)
    spatial_target = Platform.new(true)
    add_export_platform(spatial_target)
    add_tool_menu_item(MENU, _open_workbench)
    toolbar_button = Button.new()
    toolbar_button.text = "GDMini"
    toolbar_button.tooltip_text = "打开 GDMini 2D / 3D 构建台（抖音 / 微信 / TapTap / Web / ESM）"
    toolbar_button.flat = true
    toolbar_button.icon = EditorInterface.get_base_control().get_theme_icon("Export", "EditorIcons")
    toolbar_button.pressed.connect(_open_workbench)
    add_control_to_container(CONTAINER_TOOLBAR, toolbar_button)

func _open_workbench():
    if not is_instance_valid(workbench):
        workbench = Workbench.new()
        EditorInterface.get_base_control().add_child(workbench)
    workbench.open_centered()

func _exit_tree():
    remove_tool_menu_item(MENU)
    if is_instance_valid(toolbar_button):
        remove_control_from_container(CONTAINER_TOOLBAR, toolbar_button)
        toolbar_button.queue_free()
        toolbar_button = null
    if is_instance_valid(workbench):
        workbench.queue_free()
        workbench = null
    if target:
        remove_export_platform(target)
    target = null
    if spatial_target:
        remove_export_platform(spatial_target)
    spatial_target = null
