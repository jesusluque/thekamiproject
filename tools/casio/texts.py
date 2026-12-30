"""Summaries, readouts and verified examples of the two watches."""
from laws import DAYS, DIAS

M = "press MODE"


def clock(mode, extra_en="", extra_es=""):
    """The time as the display says it: 24-hour, or 12-hour with AM/PM."""
    out = []
    for c, h, m, s in (("fmt24 > 0.5", "hr", "", ""), ("fmt24 < 0.5 and clock_s < 43200", "hr", " AM", " AM"), ("fmt24 < 0.5 and clock_s >= 43200", "hr", " PM", " PM")):
        out.append({"state": "clock_s", "if": f"{mode} and {c}", "en": f"{{{h}:.0f}}:{{mi:02.0f}} {{se:02.0f}}{m}.{extra_en}", "es": f"{{{h}:.0f}}:{{mi:02.0f}} {{se:02.0f}}{s}.{extra_es}"})
    return out


def dw5600():
    days = [{"state": "wday", "if": f"mode_idx < 0.5 and set_f < 0.5 and wday > {i - 0.5} and wday < {i + 0.5}", "en": f"{d}, month {{month:.0f}}, day {{day:.0f}}, {{year:.0f}}:", "es": f"{e}, {{day:.0f}} del {{month:.0f}} de {{year:.0f}}:"} for i, (d, e) in enumerate(zip(DAYS, DIAS))]
    ro = days + clock("mode_idx < 0.5 and set_f < 0.5")
    f = {1: ("the seconds: B puts them to 00", "los segundos: B los pone a 00"), 2: ("the hour", "la hora"), 3: ("the minutes", "los minutos"), 4: ("the year", "el año"), 5: ("the month", "el mes"), 6: ("the day", "el día")}
    ro += [{"state": "set_f", "if": f"mode_idx < 0.5 and set_f > {k - 0.5} and set_f < {k + 0.5}", "en": f"Setting {a}. {{hr:.0f}}:{{mi:02.0f}}, {{year:.0f}}-{{month:.0f}}-{{day:.0f}}.", "es": f"Ajustando {b}. {{hr:.0f}}:{{mi:02.0f}}, {{day:.0f}}-{{month:.0f}}-{{year:.0f}}."} for k, (a, b) in f.items()]
    ro += [{"state": "alarm_st", "if": f"mode_idx > 0.5 and mode_idx < 1.5 and alarm_st > {k - 0.5} and alarm_st < {k + 0.5}", "en": f"Alarm mode, {{alh:.0f}}:{{alm:02.0f}} (24 h). {a}", "es": f"Modo alarma, {{alh:.0f}}:{{alm:02.0f}} (24 h). {b}"}
           for k, (a, b) in enumerate((("Alarm and hourly signal off.", "Alarma y señal horaria apagadas."), ("Alarm on.", "Alarma encendida."), ("Hourly signal on.", "Señal horaria encendida."), ("Alarm and hourly signal on.", "Alarma y señal horaria encendidas.")))]
    ro += [{"state": "tm_s", "if": f"mode_idx > 1.5 and mode_idx < 2.5 and tm_run {c} 0.5", "en": f"Countdown timer {a}: {{big_h:.0f}} h {{big_m:02.0f}} min {{big_s:02.0f}} s left.", "es": f"Cuenta atrás {b}: quedan {{big_h:.0f}} h {{big_m:02.0f}} min {{big_s:02.0f}} s."} for c, a, b in ((">", "running", "en marcha"), ("<", "stopped", "parada"))]
    ro += [{"state": "sw_s", "if": f"mode_idx > 2.5 and {c}", "en": f"{a} {{sv:.2f}} s.", "es": f"{b} {{sv:.2f}} s."} for c, a, b in (("sp_on > 0.5", "Split time (the stopwatch goes on inside):", "Tiempo parcial (sigue contando por dentro):"), ("sp_on < 0.5 and sw_run > 0.5", "Stopwatch running:", "Cronómetro en marcha:"), ("sp_on < 0.5 and sw_run < 0.5", "Stopwatch stopped:", "Cronómetro parado:"))]
    ro += [{"state": "set_f", "if": "mode_idx > 0.5 and set_f > 0.5", "en": "Digits flash: B adds one, MODE goes to the next, ADJUST ends.", "es": "Dígitos parpadeando: B suma uno, MODE pasa al siguiente, ADJUST termina."},
           {"state": "ring_k", "if": "ring_s > 0 and ring_k > 0.5 and ring_k < 1.5", "en": "The alarm is sounding: any button stops it.", "es": "Suena la alarma: cualquier botón la para."},
           {"state": "ring_k", "if": "ring_s > 0 and ring_k > 1.5 and ring_k < 2.5", "en": "The countdown has ended: any button stops the sound.", "es": "Fin de la cuenta atrás: cualquier botón para el sonido."},
           {"state": "el", "if": "el > 0.5", "en": "The backlight is on.", "es": "La luz está encendida."}]
    short = f"press ADJUST; {M}; hold start_stop 7.03; {M}; press start_stop; press start_stop; press start_stop; press ADJUST"      # 10 min round to 0, 3 s
    ex = [("What time and day does it show at the start?", "wait 0.5", {"big_a": 10, "big_b": 58, "pm_on": 1, "word": 0, "win_a": 6, "win_b": 30}, 0),
          ("How do I go through the modes?", "; ".join([M] * 4), {"mode_idx": 0}, 0),
          ("How do I set the hour one later?", f"press ADJUST; {M}; press start_stop; press ADJUST", {"hr": 11, "set_f": 0, "mode_idx": 0, "day": 30}, 0),
          ("How do I set the date to the next day, and does the day of the week follow?", f"press ADJUST; {M}; {M}; {M}; {M}; {M}; press start_stop; press ADJUST", {"day": 1, "month": 6, "wday": 6}, 0),
          ("How do I change to the 24-hour format?", "press ADJUST; press LIGHT; press ADJUST", {"fmt24": 1, "big_a": 22, "pm_on": 0}, 0),
          ("What happens at midnight at the end of the month (the alarm is set for 12:00 AM)?", f"press ADJUST; {M}; press start_stop; press ADJUST; wait 72", {"day": 1, "month": 7, "wday": 1, "ring_k": 1}, 0),
          ("How do I set the alarm for 11:00 PM, and does it sound?", f"{M}; hold ADJUST 1.2; hold start_stop 3.8; press ADJUST; {M}; wait 1", {"alarm_on": 1, "mode_idx": 0, "set_f": 0}, 0),
          ("How do I switch the alarm and the hourly signal off?", f"{M}; press start_stop", {"alarm_st": 0, "alarm_on": 0, "sig_on": 0}, 0),
          ("Does it beep on the hour?", "wait 69.05", {"ring_k": 3}, 0),
          ("How do I set the countdown to 11 minutes?", f"{M}; {M}; press ADJUST; {M}; press start_stop; press ADJUST", {"tm_set": 660, "tm_s": 660, "set_f": 0}, 0),
          ("What happens when a countdown of 3 seconds is over?", f"{M}; {M}; {short}; press start_stop; wait 4", {"tm_set": 3, "ring_k": 2, "tm_run": 0, "tm_end": 1}, 0),
          ("And with auto repeat?", f"{M}; {M}; {short}; press ADJUST; press LIGHT; press ADJUST; press start_stop; wait 4", {"ring_k": 2, "tm_run": 1, "tm_auto": 1}, 0),
          ("How do I take a split time?", f"{M}; {M}; {M}; press start_stop; wait 5; press ADJUST; wait 3", {"sp_on": 1, "sw_run": 1, "big_a": 0, "big_b": 5}, 0),
          ("How do I put the stopwatch back to zero?", f"{M}; {M}; {M}; press start_stop; wait 5; press start_stop; press ADJUST", {"sw_s": 0, "sw_run": 0}, 0),
          ("How do I switch Flash Alert off?", "hold start_stop 2.3", {"fl_on": 0}, 0)]
    en = ("The Casio G-Shock DW-5600E (1996, module 1545, later 3229) is the square shock-resistant digital quartz watch: a urethane bezel round a resin inner case, mineral glass, stainless steel back with 4 screws, 20 bar water resistance, an EL backlight and a CR2016 cell; the case measures 48.9 x 42.8 x 13.4 mm and weighs 53 g. "
          "Its display works segment by segment, and its four buttons do what Casio's guide for module 3229 says: time and date with a calendar to 2099 and 12/24 hours, all of it settable; daily, date, 1-month and monthly alarm; hourly time signal; countdown timer from 1 second to 24 hours with auto repeat; 1/100 s stopwatch with split times up to 23:59'59; backlight and Flash Alert. The buzzer sounds. The twin also estimates the supply current and the charge drawn from the cell; the band keeper and the buckle move.")
    es = ("El Casio G-Shock DW-5600E (1996, módulo 1545, después 3229) es el reloj digital cuadrado resistente a golpes. Su pantalla funciona segmento a segmento y sus cuatro botones hacen lo que dice la guía de Casio del módulo 3229: hora y fecha con calendario hasta 2099 y 12/24 horas, todo ajustable; alarma diaria, de fecha, de un mes y mensual; señal horaria; cuenta atrás de 1 segundo a 24 horas con repetición; cronómetro de 1/100 s con parciales; luz y aviso con destellos. El zumbador suena.")
    doc = {"summary_en": en, "summary_es": es, "readout": ro,
           "howto_notes": ["ADJUST is A, START·STOP is B, MODE is C and LIGHT is D in Casio's guide. The watch starts in timekeeping on Sunday 6-30 at 10:58:50 PM, 12-hour format.",
                           "Set the time and date: ADJUST (the seconds flash), MODE to go to hour, minutes, year, month, day; START·STOP adds one (held, fast); LIGHT changes 12/24 hours; ADJUST ends.",
                           "Set the alarm: in AL hold ADJUST until the hour flashes, then MODE and START·STOP as above; a month and a day make it a date alarm, a month alone an alarm of that month, a day alone a monthly alarm.",
                           "Set the countdown: in TR press ADJUST, then as above; LIGHT switches auto repeat. START·STOP runs it; stopped, ADJUST puts it back.",
                           "Stopwatch: in ST, START·STOP runs it, ADJUST shows and releases a split time, or clears it when stopped."],
           "limits": ["The hourly signal and the alarm keep Casio's times (20 s, 10 s), but the rhythm of the beeps, the flashing rate and the speed of a held button are estimates.",
                      "Where the year shows while it is set is not in the guide: the twin uses the date window.", "The quartz has no drift.",
                      "Button forces, the shock-absorbing structure and water resistance are not simulated; the currents are estimates."],
           "examples": [dict({"question_en": q, "script": s, "expect": e}, **({"tol": t} if t else {})) for q, s, e, t in ex]}
    sk = 0.12
    demo = [(1.0, "light", 0.3), (3.4, "mode", sk), (4.6, "start_stop", sk), (5.4, "mode", sk), (6.0, "mode", sk), (6.6, "start_stop", sk), (8.2, "adjust", sk), (9.2, "adjust", sk), (9.9, "start_stop", sk), (10.6, "adjust", sk), (11.2, "mode", sk),
            (11.9, "keeper_pos", (0.9, 0.8)), (13.4, "buckle_open", (0.6, 0.8)), (15.0, "light", 0.1)]
    return {"doc": doc, "demo": demo, "print": "SU 6-30  PM 10:58 50", "view": {"look": "Bodies/watch/bezel_body", "from": [0.0, -0.3, 0.95], "fill": 0.95}, "drop": lambda x: x.startswith("LCD shows the segment pattern"),
            "sources": [{"id": "S8", "url": "https://watch.co.uk/download/3489-pdf", "what": "Casio Operation Guide 3229/3421/3489: display of each mode, setting, alarm types, timer, stopwatch, Flash Alert"}],
            "assumptions": ["The display is one mesh per segment and mark, laid out on the official photo and the drawings of the guide; the shapes of the segments are drawn, not measured.",
                            "Rhythm of the beeps, flashing rate, speed of a held button, the time out of the setting (3 min) and the currents are estimates."]}


def f91w():
    A, L = "press alarm_btn", "press LIGHT"
    ro = [{"state": "wday", "if": f"mode_idx < 0.5 and wday > {i - 0.5} and wday < {i + 0.5}", "en": f"{d} {{day:.0f}}:", "es": f"{e} {{day:.0f}}:"} for i, (d, e) in enumerate(zip(DAYS, DIAS))]
    ro += clock("mode_idx < 0.5")
    ro += [{"state": "alarm_st", "if": f"mode_idx > 0.5 and mode_idx < 1.5 and alarm_st > {k - 0.5} and alarm_st < {k + 0.5}", "en": f"Daily alarm, {{alh:.0f}}:{{alm:02.0f}} (24 h). {a}", "es": f"Alarma diaria, {{alh:.0f}}:{{alm:02.0f}} (24 h). {b}"}
           for k, (a, b) in enumerate((("Alarm and hourly signal off.", "Alarma y señal horaria apagadas."), ("Alarm on.", "Alarma encendida."), ("Hourly signal on.", "Señal horaria encendida."), ("Alarm and hourly signal on.", "Alarma y señal horaria encendidas.")))]
    ro += [{"state": "sw_s", "if": f"mode_idx > 1.5 and mode_idx < 2.5 and {c}", "en": f"{a} {{sv:.2f}} s.", "es": f"{b} {{sv:.2f}} s."} for c, a, b in (("sp_on > 0.5", "Split time (the stopwatch goes on inside):", "Tiempo parcial (sigue contando por dentro):"), ("sp_on < 0.5 and sw_run > 0.5", "Stopwatch running:", "Cronómetro en marcha:"), ("sp_on < 0.5 and sw_run < 0.5", "Stopwatch stopped:", "Cronómetro parado:"))]
    f = {1: ("the seconds: A puts them to 00", "los segundos: A los pone a 00"), 2: ("the hour", "la hora"), 3: ("the minutes", "los minutos"), 4: ("the month", "el mes"), 5: ("the date", "el día"), 6: ("the day of the week", "el día de la semana")}
    ro += [{"state": "set_f", "if": f"mode_idx > 2.5 and set_f > {k - 0.5} and set_f < {k + 0.5}", "en": f"Setting {a}. {{hr:.0f}}:{{mi:02.0f}}, month {{month:.0f}}, date {{day:.0f}}.", "es": f"Ajustando {b}. {{hr:.0f}}:{{mi:02.0f}}, mes {{month:.0f}}, día {{day:.0f}}."} for k, (a, b) in f.items()]
    ro += [{"state": "ring_k", "if": "ring_s > 0 and ring_k > 0.5 and ring_k < 1.5", "en": "The alarm is sounding: LIGHT stops it.", "es": "Suena la alarma: LIGHT la para."},
           {"state": "lit", "if": "lit > 0.5", "en": "The light is on.", "es": "La luz está encendida."}]
    ex = [("What does it show at the start?", "wait 0.5", {"big_a": 15, "big_b": 53, "word": 0, "date_n": 8}, 0),
          ("How do I change to the 12-hour format?", A, {"fmt24": 0, "big_a": 3, "pm_on": 1}, 0),
          ("How do I set the hour one later?", f"{M}; {M}; {M}; {L}; {A}; {M}", {"mode_idx": 0, "set_f": 0, "hr": 16}, 0),
          ("How do I set the day of the week to Monday?", f"{M}; {M}; {M}; " + "; ".join([L] * 5) + f"; {A}; {M}", {"wday": 1, "mode_idx": 0}, 0),
          ("How do I set the alarm one hour later?", f"{M}; {L}; {A}; {L}; {L}", {"al_m": 480, "set_f": 0, "mode_idx": 1}, 0),
          ("How do I switch the alarm and the hourly signal off?", f"{M}; {A}", {"alarm_on": 0, "sig_on": 0}, 0),
          ("What happens to the date at midnight?", f"{M}; {M}; {M}; {L}; " + "; ".join([A] * 8) + f"; {L}; " + "; ".join([A] * 6) + f"; {M}; wait 50", {"day": 9, "wday": 1}, 0),
          ("How do I take a split time?", f"{M}; {M}; {A}; wait 5; {L}; wait 3", {"sp_on": 1, "sw_run": 1, "big_b": 5}, 0),
          ("How do I put the stopwatch back to zero?", f"{M}; {M}; {A}; wait 5; {A}; {L}", {"sw_s": 0, "sw_run": 0}, 0),
          ("How much charge does the light use if I hold it for 5 seconds?", "hold LIGHT 5", {"used_mAh": 0.0139}, 0.0003)]
    en = ("The Casio F-91W (1989, module 593, designed by Ryusuke Moriai) is a resin-cased digital quartz watch, 38.2 x 35.2 x 8.5 mm and 21 g, powered by a CR2016 cell (about 7 years). Its display works segment by segment, and its three buttons do what Casio's guide for module 593 says: day, date and time in 12 or 24 hours, all of it settable (February always has 28 days); daily alarm of 20 s and hourly time signal; 1/100 s stopwatch with split times up to 59'59.99\"; LED light while LIGHT is held. The buzzer sounds. "
          "The twin also tracks the supply current (1.5 µA, about 10 mA with the light) and the charge drawn from the 90 mAh cell. The keeper and the buckle of the band move.")
    es = ("El Casio F-91W (1989, módulo 593, diseñado por Ryusuke Moriai) es un reloj digital de resina de 38,2 x 35,2 x 8,5 mm y 21 g. Su pantalla funciona segmento a segmento y sus tres botones hacen lo que dice la guía de Casio del módulo 593: día, fecha y hora en 12 o 24 horas, todo ajustable (febrero tiene siempre 28 días); alarma diaria de 20 s y señal horaria; cronómetro de 1/100 s con parciales hasta 59'59,99\"; luz LED mientras se mantiene LIGHT. El zumbador suena.")
    doc = {"summary_en": en, "summary_es": es, "readout": ro,
           "howto_notes": ["LIGHT is L, MODE is C and ALARM ON·OFF/24HR is A in Casio's guide. The watch starts in timekeeping on Sunday 8 at 15:53:08, 24-hour format.",
                           "Set the time and calendar: MODE three times (the seconds flash); LIGHT goes to hour, minutes, month, date and day; A adds one (held more than 2 s, fast); MODE ends.",
                           "Set the alarm: in AL press LIGHT (the hour flashes), A adds, LIGHT goes to the minutes, LIGHT ends. A, with nothing flashing, switches alarm and hourly signal.",
                           "Stopwatch: in ST, A starts and stops; LIGHT shows and releases a split time, or clears it when stopped."],
           "limits": ["The rhythm of the beeps, the flashing rate and the speed of a held button are estimates.", "The quartz has no drift (the real one: 30 s a month at most).",
                      "The LAP mark is on the real display but not in the guide's drawings: its place is an estimate.", "The current with the light and the beep are estimates."],
           "examples": [dict({"question_en": q, "script": s, "expect": e}, **({"tol": t} if t else {})) for q, s, e, t in ex]}
    sk = 0.12
    demo = [(1.0, "light", 0.9), (2.6, "alarm_btn", sk), (3.6, "alarm_btn", sk), (4.4, "mode", sk), (5.2, "alarm_btn", sk), (6.0, "mode", sk), (6.6, "alarm_btn", sk), (8.2, "light", sk), (9.2, "light", sk), (9.9, "alarm_btn", sk), (10.5, "light", sk),
            (11.2, "mode", sk), (12.4, "mode", sk), (13.0, "keeper_pos", (0.4, 0.8)), (14.6, "buckle_open", (0.6, 0.8))]
    return {"doc": doc, "demo": demo, "print": "SU 8  15:53 08  24H", "drop": lambda x: x.startswith("The LCD shows the segment pattern") or x.startswith("Stopwatch start/stop on A"), "sources": [],
            "assumptions": ["The display is one mesh per segment and mark, laid out on the reference photo and the drawings of the guide; the shapes of the segments are drawn, not measured.",
                            "The LED current (~10 mA), the rhythm of the beeps, the flashing rate and the time out of the setting (3 min) are estimates; the band loop shape (flats + round back) and the buckle thickness are estimated; the band lengths, widths and hole pitch are measured."]}
