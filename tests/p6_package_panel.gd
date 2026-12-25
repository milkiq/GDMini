extends SceneTree

func _initialize():
    run.call_deferred()

func must(ok: bool, detail: String):
    if not ok:
        push_error("PACKAGE_PANEL_TEST " + detail)
        quit(16)

func run():
    var panel = load("res://addons/gdmini/package_panel.gd").new()
    root.add_child(panel)
    panel.add_rule({"name":"reef","prefetch":"first_present"},"res://reef/lagoon.tscn")
    panel.add_rule({"name":"reef","prefetch":"first_present"},"res://reef/")
    panel.main_limit.text = "-2"
    must(panel.rules().is_empty(),"negative budget")
    panel.main_limit.text = "3"
    panel.total_limit.text = "770000"
    panel.startup_limit.text = "7"
    must(panel.rules().is_empty(),"entry overhead")
    panel.startup_limit.text = "2200000"
    panel.media_fields.jpeg_quality.text = "110"
    must(panel.rules().is_empty(),"invalid image setting")
    panel.media_fields.jpeg_quality.text = "85"
    panel.media_fields.rgb_bits.text = "6"
    panel.media_fields.min_bytes.text = "0"
    panel.media_fields.mp3_kbps.text = "83"
    must(panel.rules().is_empty(),"invalid audio setting")
    panel.media_fields.mp3_kbps.text = "80"
    panel.media_fields.wav_rate.text = "22050"
    panel.rows[1].policy.select(0)
    must(panel.rules().is_empty(),"conflicting prefetch")
    panel.rows[1].policy.select(1)
    must(panel.write_rules(),"initial write " + panel.status.text)
    panel.load_rules()
    must(panel.readable and panel.rows.size()==2 and panel.rules().packages.size()==1,"reload")
    must(panel.rows[0].policy.selected==1 and panel.rules().main_budget==3,"prefetch and limit")
    must(panel.rules().startup_pack_bytes==2200000 and panel.rules().media=={
        "audio":{"mp3_kbps":80,"wav_rate":22050},"images":{"jpeg_quality":85,"rgb_bits":6,"min_bytes":0}
    },"delivery settings round trip")
    panel.startup_limit.clear()
    for field in panel.media_fields.values(): field.clear()
    must(not panel.rules().has("media") and not panel.rules().has("startup_pack_bytes"),"clear optional settings")
    panel._remove(panel.rows[1].line)
    panel.rows[0].policy.select(0)
    panel.total_limit.clear()
    panel.review()
    must(panel.worker!=null,"no worker")
    while panel.worker!=null: await process_frame
    var item = panel.report.get_root().get_first_child()
    must(item.get_text(0)=="PACKAGE_BUDGET" and panel.status.text.contains("合计"),
        "incomplete preflight " + panel.status.text + " " + item.get_text(0) + " " + item.get_text(3))
    panel.main_limit.clear()
    must(panel.write_rules(),"save valid policy")
    var saved = FileAccess.get_file_as_string(panel.POLICY)
    var file = FileAccess.open(panel.POLICY,FileAccess.WRITE)
    file.store_string(saved + "\n")
    file.close()
    must(not panel.write_rules(),"external edit detection")
    panel.load_rules()
    must(panel.readable and panel.rows.size()==1 and panel.write_rules(),"reload after external edit")
    print("PANEL_TEST_OK")
    panel.queue_free()
    quit()
