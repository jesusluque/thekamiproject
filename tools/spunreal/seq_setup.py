# Copyright (c) 2026 jesus luque.
# The Sequencer acceptance test, in the editor (run_seq.ps1 starts it with -ExecCmds="py seq_setup.py": the editor stays): a level with the neon
# clock (saved, for Movie Render Queue's PIE), then it waits. run_seq.ps1 drives the editor through the MCP server
# (editor_setup, editor_sequence: the 24 s LevelSequence and its keys, editor_capture with Sequencer open), and when
# it writes render.go here this renders the sequence with Movie Render Queue (a camera and a camera cut added first)
# to render\neon.<frame>.png, and writes render.done.
import math, os, unreal

HERE = os.path.dirname(os.path.abspath(__file__))
# Assets by engine version: an older engine cannot load what a newer one saved (/Game/Kami/UE58/...).
_V = unreal.SystemLibrary.get_engine_version().split(".")
FOLDER = "/Game/Kami/UE%s%s" % (_V[0], _V[1])
MAP = FOLDER + "/NeonSeqMap"
SEQ = FOLDER + "/NeonClock24"
PACKAGE = os.path.join(os.environ["KAMI_PACKAGES"], "neon_clock_kami", "neon_clock_kami.usda")


def log(text):
    unreal.log("kami seq: " + text)
    with open(os.path.join(HERE, "seq_python.log"), "a", encoding="utf-8") as f:
        f.write(text + "\n")


def setup():
    levels = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    if not (unreal.EditorAssetLibrary.does_asset_exist(MAP) and levels.load_level(MAP)):
        levels.new_level(MAP)
        actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
        twin = actors.spawn_actor_from_class(unreal.KamiTwinActor, unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0))
        twin.set_actor_label("neon_clock_kami")
        twin.set_editor_property("package", unreal.FilePath(PACKAGE))
        log("twin %s: %s" % (twin.get_editor_property("twin_id"), twin.get_editor_property("status")))
        levels.save_current_level()
    log("level " + MAP)


def twin_actor():
    for a in unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors():
        if isinstance(a, unreal.KamiTwinActor):
            return a
    return None


def add_camera(seq):
    """A cine camera framing the clock as twin_view does, and a camera cut to it over the whole sequence."""
    twin = twin_actor()
    origin, extent = twin.get_actor_bounds(False)
    radius = max(extent.length(), 5.0)
    d = unreal.Vector(-0.55, 1.0, 1.14 * math.tan(math.radians(20.0)))
    d = d * (1.0 / d.length())
    eye = origin + d * (radius / math.sin(math.radians(15.0)) * 1.05)
    actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    for a in actors.get_all_level_actors():
        if isinstance(a, unreal.CineCameraActor) and a.get_actor_label() == "KamiSeqCamera":
            actors.destroy_actor(a)
    cam = actors.spawn_actor_from_class(unreal.CineCameraActor, eye, unreal.MathLibrary.find_look_at_rotation(eye, origin))
    cam.set_actor_label("KamiSeqCamera")
    comp = cam.get_cine_camera_component()
    comp.set_editor_property("current_focal_length", 35.0)
    focus = comp.get_editor_property("focus_settings")
    focus.focus_method = unreal.CameraFocusMethod.DISABLE
    comp.set_editor_property("focus_settings", focus)
    for t in list(seq.get_tracks()):
        if isinstance(t, unreal.MovieSceneCameraCutTrack):
            seq.remove_track(t)
    binding = seq.add_possessable(cam)
    cut = seq.add_track(unreal.MovieSceneCameraCutTrack)
    section = cut.add_section()
    section.set_range(seq.get_playback_start(), seq.get_playback_end())
    section.set_camera_binding_id(seq.get_binding_id(binding))
    unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).save_current_level()
    unreal.EditorAssetLibrary.save_loaded_asset(seq)
    log("camera at %s" % eye)


EXECUTOR = None


def render():
    global EXECUTOR
    seq = unreal.load_asset(SEQ)
    add_camera(seq)
    out = os.path.join(HERE, "render")
    os.makedirs(out, exist_ok=True)
    queues = unreal.get_editor_subsystem(unreal.MoviePipelineQueueSubsystem)
    queue = queues.get_queue()
    queue.delete_all_jobs()
    job = queue.allocate_new_job(unreal.MoviePipelineExecutorJob)
    job.sequence = unreal.SoftObjectPath(SEQ + "." + SEQ.split("/")[-1])
    job.map = unreal.SoftObjectPath(MAP + "." + MAP.split("/")[-1])
    config = job.get_configuration()
    o = config.find_or_add_setting_by_class(unreal.MoviePipelineOutputSetting)
    o.output_directory = unreal.DirectoryPath(out)
    o.output_resolution = unreal.IntPoint(1280, 720)
    o.file_name_format = "neon.{frame_number}"
    o.zero_pad_frame_numbers = 5
    config.find_or_add_setting_by_class(unreal.MoviePipelineDeferredPassBase)
    config.find_or_add_setting_by_class(unreal.MoviePipelineImageSequenceOutput_PNG)
    aa = config.find_or_add_setting_by_class(unreal.MoviePipelineAntiAliasingSetting)
    aa.render_warm_up_count = 8
    aa.engine_warm_up_count = 8

    def finished(executor, success):
        log("render finished, success %s" % success)
        with open(os.path.join(HERE, "render.done"), "w") as f:
            f.write("ok" if success else "failed")

    EXECUTOR = queues.render_queue_with_executor(unreal.MoviePipelinePIEExecutor)
    EXECUTOR.on_executor_finished_delegate.add_callable_unique(finished)
    log("render started to " + out)


TICK = None


def wait(delta):
    global TICK
    go = os.path.join(HERE, "render.go")
    if os.path.exists(go):
        os.remove(go)
        unreal.unregister_slate_post_tick_callback(TICK)
        try:
            render()
        except Exception as e:
            log("render failed: %r" % e)
            with open(os.path.join(HERE, "render.done"), "w") as f:
                f.write("failed: %r" % e)


setup()
TICK = unreal.register_slate_post_tick_callback(wait)
