# Catálogo de objetos kami

320 paquetes USD. Generado con `tools/catalog.py`; los datos completos están en [catalog.json](catalog.json).

| Categoría | Objetos |
|---|---|
| appliance | 45 |
| cartridge | 4 |
| electronics | 77 |
| furniture | 33 |
| household | 2 |
| kitchen | 5 |
| lighting (layered physical rig: root + MaterialX looks + UsdPhysics rig + geometry payload) | 1 |
| mechanical | 109 |
| tools | 10 |
| transport | 1 |
| utility | 33 |

## appliance (45)

| id | Objeto | Controls | Ports | Versión |
|---|---|---|---|---|
| `aeropress` | AeroPress Original coffee press (current polypropylene generation) | 11 | `coffee_fluid`, `cup_in_mech`, `water_fluid_in` | 3.2.1 |
| `alessi_9093` | Alessi 9093 kettle (Michael Graves), classic | 6 | `water_fluid` | 2.1.1 |
| `ball_mason_jar` | Ball Regular Mouth Quart Mason Jar (62000) with flat lid and band | 8 | `closure_mech`, `contents_fluid`, `pour_fluid`, `sound_out_acoustic`, `water_fluid_in`, `weight_mech` | 2.1.1 |
| `bodum_chambord8` | Bodum Chambord French press 8 cup 1.0 l (1928-16, chrome) | 7 | `coffee_fluid`, `water_fluid_in` | 2.2.0 |
| `brabantia_pedal_bin` | Brabantia NewIcon Pedal Bin 30 L, Matt Steel | 4 | `lid_mech` | 2.1.0 |
| `braun_kf20` | Braun KF 20 Aromaster drip coffee maker (type 4 050, yellow-orange, 220 V 750 W, 10 cups) | 12 | `coffee_out_fluid`, `cord_probe`, `dose_mech`, `power_in_cee7_7`, `water_fluid_in` | 2.2.2 |
| `chemex_6cup` | Chemex Classic six-cup coffeemaker (CM-6A) | 4 | `coffee_fluid`, `water_fluid_in` | 2.3.1 |
| `comandante_c40` | Comandante C40 MK4 Nitro Blade hand coffee grinder (black) | 6 | `crank_load_mech`, `grounds_out_data`, `hand_mech` | 2.2.1 |
| `dualit_classic2` | Dualit Classic 2-slot toaster (NewGen, polished) | 5 | `cord_probe`, `power_in_bs1363`, `slot_mech`, `toast_out_mech` | 2.4.1 |
| `dyson_dc01` | Dyson DC01 Dual Cyclone upright vacuum cleaner (UK standard, grey and yellow, 240 V 1200 W) | 9 | `bin_mech`, `cord_probe`, `power_in_bs1363`, `sound_out_acoustic` | 2.2.0 |
| `electric_toothbrush` | electric toothbrush | 5 | `brush_mech`, `input_probe`, `mass_mech`, `power_in_cee7_16`, `sound_out_acoustic` | 1.1.0 |
| `global_g2` | Global G-2 cook's knife 20 cm | 13 | `edge_out_data`, `hand_mech`, `portion_mech`, `slice_mech` | 3.1.0 |
| `hair_dryer` | Hair dryer | 7 | `air_out_fluid`, `input_probe`, `mass_mech`, `nozzle_thermal`, `outlet_mech`, `power_in_bs1363` | 1.1.1 |
| `hand_mixer` | Hand mixer | 6 | `input_probe`, `mass_mech`, `power_in_cee7_16`, `tools_mech` | 1.0.0 |
| `hario_buono` | Hario V60 Drip Kettle Buono 1.2 L (VKB-120HSV) | 5 | `base_thermal`, `heat_in_thermal`, `mass_out_mech`, `water_fluid` | 1.1.2 |
| `hario_v60_02` | Hario V60 coffee dripper 02, ceramic, white (VDC-02W) | 4 | `coffee_fluid`, `water_fluid_in` | 2.1.1 |
| `kitchen_timer_lux` | Lux Minute Minder 60-minute kitchen timer (model 2428, white) | 4 | `done_out_data`, `reference_in_data`, `shot_fluid`, `sound_out_acoustic` | 3.1.0 |
| `kitchenaid_artisan` | KitchenAid Artisan tilt-head stand mixer KSM150PS (4.8 L) | 8 | `bowl_mech`, `cord_probe`, `hub_mech`, `power_in_nema5_15` | 1.5.1 |
| `la_pavoni` | La Pavoni Europiccola Lusso | 14 | `element_probe`, `espresso_fluid`, `grounds_in_data`, `power_in_cee7_7`, `steam_thermal`, `water_fluid_in` | 3.1.1 |
| `le_creuset_24` | Le Creuset Signature round casserole 24 cm (Volcanic) | 7 | `base_thermal`, `heat_in_thermal`, `weight_mech` | 1.2.1 |
| `lodge_l8sk3` | Lodge L8SK3 10.25 in cast-iron skillet | 7 | `food_in_thermal`, `food_mech_in`, `heat_in_thermal`, `heat_out_thermal`, `mass_out_mech` | 3.1.1 |
| `microplane_zester` | Microplane Classic Zester/Grater 40020 (black handle) | 8 | `blade_mech`, `food_in_mech`, `grated_mech`, `hand_mech`, `hang_mech` | 3.2.0 |
| `microwave_oven` | Microwave oven 20 L | 7 | `cavity_thermal`, `input_probe`, `load_mech`, `power_in_cee7_7` | 1.2.1 |
| `moka_express6` | Bialetti Moka Express, 6 cups | 3 | `coffee_fluid`, `contents_fluid`, `steam_thermal` | 2.0.1 |
| `nalgene_32` | Nalgene 32 oz Wide Mouth Tritan bottle, clear with green loop-top cap (2020-3732) | 9 | `contents_fluid`, `loop_mech`, `pour_fluid`, `water_fluid_in`, `weight_mech` | 2.0.0 |
| `nespresso_essenza` | Nespresso Essenza Mini C30 (Pure White) | 10 | `capsule_in_mech`, `cup_in_mech`, `espresso_fluid`, `power_in_bs1363` | 3.1.1 |
| `oxo_salad_spinner` | OXO Good Grips Salad Spinner (large, 32480) | 4 | `spin_mech`, `water_fluid` | 2.1.0 |
| `peugeot_paris` | Peugeot Paris u'Select pepper mill 22 cm (natural beech) | 6 | `ground_mech`, `hand_mech`, `mill_mech`, `turn_load_mech` | 2.1.0 |
| `pipistrello` | Martinelli Luce Pipistrello 620/OP | 3 | `light_out_optical`, `power_in_cee7_16` | 2.1.0 |
| `pulltap` | Pulltap's Classic Graphite double-lever waiter's corkscrew (Pulltex 109-142-00) | 10 | `cork_in_mech`, `cork_mech`, `weight_mech` | 3.0.1 |
| `pyrex_cup` | Pyrex 2-cup glass measuring cup (Prepware 6001075, red graphics, open handle) | 5 | `contents_fluid`, `espresso_fluid_in`, `mass_out_mech`, `pour_fluid`, `water_fluid_in`, `weight_mech` | 2.0.0 |
| `rancilio_silvia` | Rancilio Silvia V6 E espresso machine | 16 | `cup_in_mech`, `element_probe`, `espresso_fluid`, `grounds_in_data`, `power_in_cee7_7`, `steam_thermal` … | 3.0.1 |
| `saucepan_20` | Stainless steel saucepan 20 cm with glass lid (IKEA MIDDAGSMAT 3 l) | 6 | `base_thermal`, `contents_fluid`, `heat_in_thermal`, `pour_fluid`, `water_fill_fluid`, `weight_mech` | 1.0.2 |
| `smeg_klf03` | SMEG KLF03 kettle, 50's Style, 1.7 l (cream) | 7 |  | 1.1.2 |
| `stanley_classic_bottle` | Stanley Classic Legendary Bottle 1.1 qt / 1.0 L, Hammertone Green (10-08266-001) | 12 | `coffee_fluid_in`, `contents_fluid`, `cup_contents_fluid`, `pour_fluid`, `water_fluid_in`, `weight_mech` | 2.1.0 |
| `steam_iron` | Steam iron | 7 | `input_probe`, `mass_mech`, `power_in_cee7_7`, `soleplate_thermal`, `spray_out_fluid`, `steam_out_fluid` … | 1.0.0 |
| `stelton_em77` | Stelton EM77 vacuum jug 1 l (red) | 4 | `pour_fluid`, `weight_mech` | 2.1.1 |
| `stick_blender` | Stick blender | 11 | `blade_mech`, `food_in_fluid`, `hub_mech`, `input_probe`, `mass_mech`, `power_in_cee7_16` | 1.1.0 |
| `swing_a_way` | Swing-A-Way 407 portable can opener (avocado green, St. Louis) | 7 | `can_in_mech`, `lid_mech`, `weight_mech` | 3.0.1 |
| `tizio` | Artemide Tizio (halogen, black) | 5 | `light_out_optical`, `power_in_cee7_16` | 2.1.0 |
| `vornado_660` | Vornado 660 Large Whole Room Air Circulator | 8 | `airflow_fluid`, `cord_probe`, `power_in_nema1_15`, `sound_out_acoustic` | 2.5.0 |
| `weber_original57` | Weber Original Kettle 57 cm charcoal barbecue (1502202) | 5 | `fire_thermal`, `smoke_out_aerosol`, `thermocouple_probe` | 2.1.0 |
| `wusthof_classic8` | Wusthof Classic 8in cook's knife | 12 | `edge_out_data`, `hand_mech`, `portion_mech`, `slice_mech` | 2.0.0 |
| `zassenhaus_brasilia` | Zassenhaus Brasilia coffee mill (natural beech) | 5 | `grounds_out_data` | 2.1.1 |
| `zyliss_susi3` | ZYLISS Susi 3 garlic press (12084, silver with red cleaner) | 9 | `chamber_mech`, `garlic_mech`, `weight_mech` | 2.0.1 |

## cartridge (4)

| id | Objeto | Controls | Ports | Versión |
|---|---|---|---|---|
| `gb_cart_2048` | 2048-gb Game Boy cartridge (DMG Game Pak form) | 1 | `rom_out_gb_cart_edge_32` | 1.2.0 |
| `gb_cart_dmg_acid2` | dmg-acid2 test cartridge (DMG Game Pak form) | 1 | `rom_out_gb_cart_edge_32` | 1.2.0 |
| `gb_cart_libbet` | Libbet and the Magic Floor Game Boy cartridge (DMG Game Pak form) | 1 | `rom_out_gb_cart_edge_32` | 1.2.0 |
| `gb_cart_tobu_tobu_girl` | Tobu Tobu Girl Game Boy cartridge (DMG Game Pak form) | 1 | `rom_out_gb_cart_edge_32` | 1.2.0 |

## electronics (77)

| id | Objeto | Controls | Ports | Versión |
|---|---|---|---|---|
| `apple_ii` | Apple II (1977) | 54 | `cord_probe`, `power_in_nema5_15`, `sound_out_acoustic`, `video_out_rca` | 3.3.0 |
| `atari_2600` | Atari Video Computer System (2600) heavy sixer | 8 | `controller_de9_1`, `controller_de9_2`, `power_in_ts35dc`, `rf_out_rca` | 3.2.1 |
| `atari_cx40` | Atari CX40 joystick | 3 | `joystick_out_de9` | 2.2.1 |
| `auratone_5c` | Auratone 5C Super Sound Cube | 3 | `sound_out_acoustic`, `speaker_in_spk`, `terminals_probe` | 1.1.1 |
| `beogram_4000` | Bang & Olufsen Beogram 4000 tangential turntable | 11 | `phono_out_din5`, `platter_out_mech`, `power_in_cee7_16`, `record_in_mech` | 3.2.0 |
| `boss_ds1` | Boss DS-1 Distortion | 7 | `instrument_in_trs635`, `instrument_out_trs635`, `power_in_6lr61`, `power_in_dc` | 1.2.0 |
| `braun_ab1` | Braun AB 1 travel alarm clock (black; re-edition BC02X tooling) | 9 | `power_in_lr6`, `reference_in_data`, `time_out_data` | 2.2.1 |
| `braun_et66` | Braun ET66 pocket calculator | 28 | `check_in_data`, `display_out_data`, `power_in_lr44` | 2.1.0 |
| `braun_sk4` | Braun SK 4 Phonosuper radio-phonograph ('Schneewittchensarg') | 12 | `power_in_cee7_16`, `record_in_mech`, `sound_out_acoustic` | 3.3.1 |
| `braun_t3` | Braun T 3 pocket transistor radio (transistor 3) | 4 | `power_in_r6`, `sound_out_acoustic` | 2.1.0 |
| `braun_tp1` | Braun TP 1 phono-transistor combination (T 4 radio + P 1 record player) | 11 | `power_in_r6`, `record_in_mech`, `sound_out_acoustic` | 3.2.1 |
| `bt_speaker_cyl` | Cylindrical Bluetooth speaker with AUX in | 15 | `audio_in_bt`, `line_in_trs35`, `power_in_usbpwr`, `sink_out_usbpwr`, `sound_out_acoustic`, `status_out_bt` | 2.2.0 |
| `casio_ca53w` | Casio CA-53W calculator watch (module 3208) | 18 | `display_out_data`, `power_in_cr2016`, `time_out_data` | 2.1.1 |
| `casio_dw5600` | Casio G-Shock DW-5600E (module 3229) | 6 | `power_in_cr2016`, `time_out_data` | 2.1.1 |
| `casio_f91w` | Casio F-91W (module 593) | 5 | `cell_probe`, `power_in_cr2016`, `time_out_data` | 2.1.1 |
| `commodore_1530` | Commodore 1530 Datasette (C2N) | 15 | `cassette_seat_mech`, `power_in_edge`, `tape_in_edge`, `tape_out_edge`, `transport_out_mech` | 1.1.1 |
| `commodore_1702` | Commodore 1702 colour video monitor | 15 | `audio_in_rca_1`, `audio_in_rca_2`, `chroma_in_rca`, `cord_probe`, `luma_in_rca`, `power_in_nema1_15` … | 1.2.0 |
| `commodore_c64` | Commodore 64 home computer (1982, NTSC breadbin) | 68 | `power_in_cbmpwr`, `rf_out_rca`, `video_out_din8` | 3.2.0 |
| `copal_caravelle` | Copal 227 flip alarm clock (cream case, black face, 12-hour, 50 Hz) | 8 | `power_in_bs1363`, `reference_in_data`, `time_out_data` | 2.6.1 |
| `dewalt_dcd771` | DeWalt DCD771 20V MAX* compact drill/driver (with DCB203 2.0 Ah pack) | 11 | `bit_in_mech`, `chuck_mech`, `pack_current_probe`, `power_in_pack`, `terminals_probe`, `vise_mech` … | 3.6.1 |
| `dualshock_scph1200` | Sony DualShock analog controller (SCPH-1200) | 21 | `pad_out_psx9`, `rumble_mech` | 2.1.2 |
| `fender_champ_5f1` | Fender Champ 5F1 | 5 | `instrument_in_trs635_1`, `instrument_in_trs635_2`, `power_in_nema1_15`, `sound_out_acoustic` | 1.1.0 |
| `floppy_35_sony` | 3.5 in micro floppy disk (Macintosh 400K) | 6 | `disk_out_mech`, `drive_in_data` | 1.1.0 |
| `fluke_87v` | Fluke 87V True RMS Multimeter | 19 | `meter_load_probe`, `reading_out_data`, `sound_out_acoustic`, `test_leads_probe` | 2.3.0 |
| `gameboy_dmg01` | Nintendo Game Boy (DMG-01) | 12 | `cells_probe`, `phones_out_trs35`, `power_in_lr6`, `rom_in_gb_cart_slot_32`, `sound_out_acoustic` | 3.1.1 |
| `gpo746` | GPO Telephone No. 746 (rotary dial table telephone) | 9 | `line_in_bs6312`, `line_out_bs6312`, `sound_out_acoustic` | 2.4.1 |
| `hp12c` | Hewlett-Packard HP-12C financial calculator | 40 | `check_in_data`, `display_out_data`, `power_in_lr44` | 2.1.0 |
| `hp35` | Hewlett-Packard HP-35 scientific pocket calculator | 38 | `check_in_data`, `display_out_data`, `power_in_pack` | 2.2.0 |
| `ibm_model_m` | IBM Model M Enhanced Keyboard 1391401 | 102 | `case_mech`, `keyboard_out_mdin6` | 2.2.1 |
| `imac_g3_bondi` | Apple iMac G3 (Bondi Blue, 1998) | 7 | `cord_probe`, `disc_in_mech`, `power_in_nema5_15`, `power_out_usbpwr`, `tray_mech`, `usb_in_usb_a` … | 3.1.1 |
| `iphone_2g` | Apple iPhone (1st generation, 8 GB) | 10 | `ambient_optical`, `power_in_dock30`, `screen_optical` | 2.1.0 |
| `ipod_classic1` | Apple iPod (1st generation, 5 GB) | 8 | `phones_out_trs35`, `power_in_fw6` | 2.1.0 |
| `jvc_c1455` | JVC C-1455US 13-inch colour TV | 18 | `light_out_optical`, `power_in_nema1_15`, `rf_in_f` | 2.0.2 |
| `keyboard_60_mech` | 60 % mechanical keyboard (ANSI, USB-C) | 6 | `hid_out_usb_a`, `power_in_usbpwr`, `sink_out_usbpwr`, `weight_mech` | 1.1.0 |
| `koss_portapro` | Koss Porta Pro (Classic) | 11 | `phones_in_trs35`, `sound_out_acoustic` | 3.5.2 |
| `led_bulb_a60_e27` | LED lamp A60 E27 806 lm 2700 K (generic) | 4 | `input_probe`, `light_out_optical`, `power_in_e27` | 2.2.0 |
| `mac128k` | Apple Macintosh 128K (M0001) | 7 | `cord_probe`, `disk_in_mech`, `mouse_in_de9`, `power_in_nema5_15`, `screen_out_data` | 3.0.0 |
| `marantz_2270` | Marantz 2270 stereophonic receiver | 24 | `aux_in_rca`, `cord_probe`, `headphone_out_trs635`, `phono_in_rca`, `power_in_nema1_15`, `speaker_out_spk_l` … | 1.2.0 |
| `megadrive_1601` | Sega Mega Drive (model 1, MK-1601-07, PAL Asia) | 9 | `av_out_din8`, `cart_in_edge`, `controller_de9_1`, `controller_de9_2`, `phones_out_trs35`, `power_in_dc` | 3.2.0 |
| `megadrive_pad_3b` | Sega Mega Drive Control Pad (model 1650, 3 buttons) | 8 | `pad_out_de9`, `power_in_de9` | 1.1.1 |
| `microsd_sd_adapter` | microSD card 64 GB with SD adapter | 9 | `data_out_sd`, `data_out_usd`, `host_in_sd`, `host_in_usd`, `power_in_sd`, `power_in_usd` … | 2.1.0 |
| `motorola_startac` | Motorola StarTAC 3000 | 7 | `battery_probe`, `phone_in_data`, `power_in_pack`, `sound_out_acoustic` | 2.1.1 |
| `mx_master3` | Logitech MX Master 3 wireless mouse | 17 | `hid_out_usb_a`, `power_in_usbpwr`, `sink_out_usbpwr`, `weight_mech` | 3.0.0 |
| `nes_001` | Nintendo Entertainment System (NES-001 Control Deck) | 8 | `controller_nes7_1`, `controller_nes7_2`, `power_in_nespwr`, `rf_out_rca`, `video_out_rca` | 2.0.1 |
| `nes_controller` | Nintendo Entertainment System controller (NES-004) | 8 | `pad_out_nes7` | 2.1.1 |
| `nes_zapper` | Nintendo Zapper light gun (NES-005, grey) | 9 | `gun_out_nes7`, `light_in_optical`, `power_in_nes7` | 1.0.2 |
| `nimh_charger_aa` | NiMH battery charger with 4 AA cells | 13 | `cell1_in_lr03`, `cell1_in_lr6`, `cell1_probe`, `cells_out_hr6`, `power_in_usbpwr`, `sink_out_usbpwr` | 1.1.0 |
| `nokia_3310` | Nokia 3310 | 21 | `battery_probe`, `keypad_out_data`, `power_in_pack` | 2.1.0 |
| `op1` | Teenage Engineering OP-1 portable synthesizer (original) | 64 | `power_in_usb_mini_b`, `sound_out_acoustic` | 2.1.1 |
| `power_bank_10k` | Power bank 10 000 mAh, USB-C PD 20 W | 13 | `power_in_usbpwr`, `power_out_usbpwr`, `power_out_usbpwr_2`, `power_out_usbpwr_3`, `sink_in_usbpwr`, `sink_in_usbpwr_2` … | 1.1.0 |
| `power_strip_4` | 4-way Schuko power strip with switch (generic) | 8 | `input_probe`, `load_in_probe_1`, `load_in_probe_2`, `load_in_probe_3`, `load_in_probe_4`, `power_in_cee7_7` … | 1.1.1 |
| `ps1_scph1001` | Sony PlayStation SCPH-1001 | 7 | `av_out_rca`, `controller_psx9_1`, `controller_psx9_2`, `cord_probe`, `disc_seat_mech`, `memcard_edge_1` … | 3.0.0 |
| `qi_pad_15w` | Qi wireless charging pad 15 W, USB-C input | 11 | `charge_out_qi`, `load_in_qi`, `power_in_usbpwr`, `sink_out_usbpwr` | 2.1.0 |
| `roberts_revival` | Roberts Revival RD-60 DAB/FM RDS digital radio (red) | 16 |  | 1.1.3 |
| `rocker_light_switch` | Rocker light switch | 6 | `input_probe`, `load_in_probe`, `power_in_terminals`, `power_out_terminals`, `sound_out_acoustic` | 1.1.0 |
| `roland_tr808` | Roland TR-808 Rhythm Composer | 56 | `line_out_trs635`, `power_in_bs1363`, `tempo_out_data` | 2.1.0 |
| `schuko_socket` | Schuko wall socket | 4 | `input_probe`, `load_in_probe`, `power_in_terminals`, `power_out_cee7_3`, `sound_out_acoustic` | 1.0.0 |
| `shure_55sh` | Shure 55SH Series II dynamic microphone | 5 | `mic_out_xlr3`, `sound_in_acoustic` | 2.1.0 |
| `shure_sm58` | Shure SM58 dynamic vocal microphone | 4 | `mic_out_xlr3`, `mount_in_uns58`, `sound_in_acoustic` | 3.1.1 |
| `smart_plug_meter` | Smart plug with energy meter (generic, Schuko 16 A) | 10 | `input_probe`, `load_in_probe`, `meter_out_data`, `power_in_cee7_7`, `power_out_cee7_3` | 1.1.0 |
| `smartphone_generic` | smartphone | 19 | `audio_out_bt`, `charge_in_qi`, `host_out_usbpwr`, `light_out_optical`, `load_out_qi`, `power_in_usbpwr` … | 1.2.1 |
| `sony_mdr7506` | Sony MDR-7506 professional headphones | 10 | `audio_in_trs35`, `weight_mech` | 2.0.1 |
| `sony_trinitron` | Sony Trinitron KV-1311CR 13-inch colour TV / RGB monitor | 19 | `cord_probe`, `power_in_nema1_15`, `rf_in_f`, `rgb_in_sony34`, `video_in_rca` | 2.0.1 |
| `swatch_gent` | Swatch Gent (GB247R BLACK SUIT, 34 mm) | 11 | `power_in_sr1130`, `reference_in_data`, `time_out_data` | 2.0.1 |
| `tamagotchi_p1` | Bandai Tamagotchi (1996/97, P1) | 6 | `pet_out_data`, `power_in_lr44`, `watch_in_data` | 2.0.1 |
| `technics_sl1200mk2` | Technics SL-1200MK2 quartz direct-drive turntable | 13 | `phono_out_rca`, `power_in_nema1_15`, `record_in_mech` | 3.2.1 |
| `ti84_plus` | Texas Instruments TI-84 Plus graphing calculator | 51 | `display_out_data`, `power_in_lr03` | 2.1.1 |
| `tivoli_model_one` | Tivoli Audio Model One AM/FM table radio (walnut / beige) | 9 | `line_in_trs35`, `power_in_cee7_16`, `sound_out_acoustic` | 2.0.1 |
| `tv_remote` | TV remote control | 33 | `input_probe`, `ir_out_optical`, `power_in_lr03` | 1.0.0 |
| `tws_earbuds` | True-wireless earbuds with charging case | 17 | `audio_in_bt`, `charge_in_qi`, `load_out_qi`, `power_in_usbpwr`, `sink_out_usbpwr`, `sound_out_acoustic` … | 2.1.0 |
| `usb_flash_64` | USB-C flash drive 64 GB, USB 3.2 | 13 | `power_in_usbpwr_a`, `power_in_usbpwr_c`, `sink_out_usbpwr_a`, `sink_out_usbpwr_c`, `storage_out_data` | 1.1.0 |
| `usbc_charger_65w` | USB-C GaN charger 65 W (generic, EU plug) | 7 | `input_probe`, `power_in_cee7_16`, `power_out_usbpwr`, `sink_in_usbpwr` | 1.1.0 |
| `walkman_tpsl2` | Sony Walkman TPS-L2 stereo cassette player | 9 | `cassette_seat_mech`, `phones_out_trs35`, `power_in_dc`, `power_in_lr6` | 3.0.1 |
| `we500_phone` | Western Electric 500 desk telephone (500 C/D, black, 1955) | 10 | `line_out_rj11`, `sound_out_acoustic` | 2.0.1 |
| `webcam_1080p` | 1080p USB webcam with clip (UVC) | 12 | `clip_mech`, `input_probe`, `mount_in_iso1222`, `power_in_usbpwr`, `scene_light_in_optical`, `sink_out_usbpwr` … | 1.1.1 |
| `yamaha_dx7` | Yamaha DX7 (1983) | 110 | `cart_in_edge`, `line_out_trs635`, `midi_in_din5`, `power_in_bs1363` | 3.0.1 |
| `zx_spectrum` | Sinclair ZX Spectrum 48K | 41 | `power_in_dc`, `rf_out_rca` | 3.0.1 |

## furniture (33)

| id | Objeto | Controls | Ports | Versión |
|---|---|---|---|---|
| `aeron_b` | Herman Miller Aeron Chair (classic), size B | 11 | `load_mech`, `mass_mech`, `seat_mech` | 1.4.0 |
| `alex` | IKEA ALEX drawer unit 36x70 cm, white | 5 | `drawers_mech`, `top_mech` | 2.2.0 |
| `artek_stool60` | Artek Stool 60 | 4 | `load_mech`, `seat_mech`, `stack_mech` | 2.1.0 |
| `barcelona_chair` | Knoll Barcelona Chair (250LS, stainless, black leather) | 2 |  | 1.3.1 |
| `bertoia_diamond` | Knoll Bertoia Diamond Chair (polished chrome, seat pad) | 6 | `light_in_optical`, `load_in_mech`, `mass_out_mech`, `seat_out_mech`, `sitter_in_mech` | 1.4.0 |
| `butterfly_stool` | Vitra Butterfly Stool (Sori Yanagi) | 9 | `load_mech`, `mass_mech`, `ply_mech` | 2.1.1 |
| `cassina_lc4` | Cassina LC4 chaise longue | 7 | `light_in_optical`, `load_mech`, `mass_mech`, `seat_mech`, `stability_mech`, `tilt_mech` | 1.2.0 |
| `cesca_b32` | Knoll Cesca Chair, armless (Marcel Breuer B32) | 7 | `bounce_mech`, `light_in_optical`, `load_mech`, `mass_mech`, `seat_mech`, `stability_mech` | 2.1.1 |
| `ch07_shell` | Carl Hansen & Son CH07 Shell Chair | 8 | `light_in_optical`, `load_mech`, `mass_mech`, `seat_mech`, `stability_mech` | 2.1.1 |
| `componibili_3` | Kartell Componibili round, 3 elements (4967), red | 15 | `lid_mech`, `load_mech_b`, `load_mech_m`, `load_mech_t`, `stack_mech` | 3.2.0 |
| `eames_dsw` | Vitra Eames Plastic Side Chair DSW | 2 | `load_mech`, `seat_mech` | 2.1.0 |
| `eames_hang_it_all` | Eames Hang-It-All (Herman Miller, multi colour) | 17 | `hook_mech_b1`, `hook_mech_b2`, `hook_mech_b3`, `hook_mech_b4`, `hook_mech_m1`, `hook_mech_m2` … | 3.1.0 |
| `eames_lounge_670` | Herman Miller Eames Lounge Chair 670 | 7 | `light_in_optical`, `load_mech`, `mass_mech`, `seat_mech`, `shock_mounts_mech`, `stability_mech` … | 2.5.0 |
| `egg_chair` | Fritz Hansen Egg chair 3316 | 8 | `light_in_optical`, `load_mech`, `mass_mech`, `seat_mech`, `stability_mech` | 2.4.0 |
| `emeco_1006` | Emeco 1006 Navy Chair, hand brushed | 2 | `load_mech`, `seat_mech` | 2.1.0 |
| `ikea_bekvam` | IKEA BEKVÄM step stool | 17 | `height_mech`, `load_mech_low`, `load_mech_top`, `mass_mech`, `step_mech` | 2.1.0 |
| `ikea_billy` | IKEA BILLY bookcase 80x28x202 cm, white | 12 | `shelf_mech`, `shelf_mech_1`, `shelf_mech_2`, `shelf_mech_3`, `shelf_mech_4`, `shelf_mech_b` … | 3.1.1 |
| `ikea_frosta` | IKEA FROSTA stool | 4 | `load_mech`, `seat_mech`, `stack_mech` | 2.1.0 |
| `ikea_kallax_2x2` | IKEA KALLAX shelving unit 77x77 cm, white | 12 | `cube_mech_bl`, `cube_mech_br`, `cube_mech_tl`, `cube_mech_tr`, `shelf_mech`, `top_mech` | 2.1.1 |
| `ikea_lack` | IKEA LACK side table 55x55 cm, white | 7 | `table_mech`, `top_mech` | 3.1.0 |
| `ikea_poang` | IKEA POÄNG armchair, birch veneer / Knisa light beige | 2 |  | 1.4.0 |
| `louis_ghost` | Kartell Louis Ghost | 12 | `compare_mech`, `light_in_optical`, `light_out_optical`, `load_mech`, `mass_mech`, `seat_mech` … | 2.1.0 |
| `noguchi_table` | Isamu Noguchi coffee table (Herman Miller), walnut base, 3/4 in glass | 8 | `light_in_optical`, `load2_mech`, `load_mech`, `support_mech`, `under_glass_optical`, `weight_mech` | 3.0.0 |
| `office_chair_gaslift` | Office task chair with gas lift | 9 | `floor_mech`, `load_mech`, `seat_mech`, `sound_out_acoustic` | 1.0.0 |
| `panton_chair` | Vitra Panton Chair | 3 | `load_mech`, `seat_mech`, `stack_mech` | 2.1.0 |
| `series7_3107` | Fritz Hansen Series 7 chair, model 3107 (coloured ash red, chrome base, seat height 46.5 cm) | 2 |  | 1.2.0 |
| `thonet14` | Thonet No. 14 / 214 bentwood chair, cane seat | 1 | `load_mech`, `seat_mech` | 2.3.0 |
| `tip_ton` | Vitra Tip Ton | 8 | `light_in_optical`, `load_mech`, `mass_mech`, `seat_mech`, `stack_mech`, `tilt_mech` | 2.1.0 |
| `tolix_a` | Tolix Chaise A (A Chair), varnished raw steel | 2 | `load_mech`, `seat_mech` | 2.0.0 |
| `tulip_table` | Knoll Saarinen side table, round 20 in, white base, Carrara marble | 4 |  | 1.1.2 |
| `usm_haller_1x2` | USM Haller sideboard 1x2 (lowboard, 2 drop-down doors), pure white RAL 9010 | 19 | `load_mech_a`, `load_mech_b`, `mass_mech`, `top_mech` | 3.1.0 |
| `wassily_b3` | Knoll Wassily Chair (Marcel Breuer B3) | 1 | `load_mech`, `seat_mech` | 2.1.0 |
| `wishbone_ch24` | Carl Hansen & Søn CH24 Wishbone Chair, oak soap, natural paper cord | 1 |  | 1.2.0 |

## household (2)

| id | Objeto | Controls | Ports | Versión |
|---|---|---|---|---|
| `bathroom_scale` | Digital glass bathroom scale | 7 | `input_probe`, `load_mech`, `power_in_cr2032`, `weight_mech` | 1.1.0 |
| `smoke_detector_9v` | Optical smoke alarm, 9 V battery (EN 14604) | 8 | `fire_in_thermal`, `input_probe`, `power_in_6lr61`, `smoke_in_aerosol`, `sound_out_acoustic`, `status_out_data` | 1.2.0 |

## kitchen (5)

| id | Objeto | Controls | Ports | Versión |
|---|---|---|---|---|
| `cutting_board_bamboo` | Bamboo cutting board | 9 | `board_mech`, `edge_in_data`, `food_mech_in`, `surface_out_data` | 1.1.0 |
| `electric_kettle_17` | Electric kettle 1.7 l, glass, 2.2 kW | 9 | `input_probe`, `mass_out_mech`, `power_in_cee7_7`, `wall_thermal`, `water_fill_fluid`, `water_fluid` | 1.2.0 |
| `frying_pan_28` | Non-stick aluminium frying pan 28 cm, induction base (IKEA HEMLAGAD) | 7 | `base_thermal`, `contents_fluid`, `heat_in_thermal`, `smoke_out_aerosol`, `weight_mech` | 1.1.1 |
| `induction_hob_2kw` | Portable single induction hob 2 kW | 13 | `heat_out_thermal`, `input_probe`, `pan_in_mech`, `pan_in_thermal`, `power_in_cee7_7` | 1.1.1 |
| `probe_thermometer` | Instant-read digital probe thermometer | 11 | `input_probe`, `power_in_lr44`, `probe_in_fluid`, `probe_in_thermal`, `reading_out_data` | 1.1.0 |

## lighting (layered physical rig: root + MaterialX looks + UsdPhysics rig + geometry payload) (1)

| id | Objeto | Controls | Ports | Versión |
|---|---|---|---|---|
| `anglepoise1227` | Anglepoise Original 1227 desk lamp | 8 | `light_out_optical`, `power_in_bs546` | 2.3.0 |

## mechanical (109)

| id | Objeto | Controls | Ports | Versión |
|---|---|---|---|---|
| `anglepoise_type75` | Anglepoise Type 75 desk lamp, Jet Black | 6 | `cord_probe`, `light_out_optical`, `mass_mech`, `power_in_nema1_15` | 2.2.0 |
| `artemide_tolomeo` | Artemide Tolomeo Tavolo LED (A004800) on the Ø 230 base | 8 | `cord_probe`, `light_out_optical`, `power_in_cee7_16` | 2.3.0 |
| `bahco_8070` | BAHCO 8070 adjustable wrench 6 in / 155 mm | 5 | `jaws_mech` | 2.1.1 |
| `bestlite_bl1` | Bestlite BL1 table lamp, Chrome / Black Semi Matt (GUBI) | 8 | `cord_probe`, `lamp_out_e27`, `light_out_optical`, `power_in_cee7_16` | 2.2.0 |
| `bic_cristal` | BIC Cristal Original ballpoint pen (medium 1.0, blue) | 7 | `ink_line_out_data`, `tip_mech`, `trace_mech` | 2.2.1 |
| `bike_floor_pump` | Bicycle floor pump | 4 | `air_out_fluid`, `base_mech`, `tyre_in_fluid` | 1.0.0 |
| `boston_ks` | Boston Model KS crank pencil sharpener | 10 | `crank_load_mech`, `hand_mech`, `pencil_mech`, `pencil_out_mech`, `shavings_mech` | 3.1.0 |
| `brompton_m6l` | Brompton M6L (2010, Orange) | 18 | `front_block_mech`, `ride_mech` | 2.1.0 |
| `canon_ae1` | Canon AE-1 35 mm SLR camera with FD 50mm f/1.8 S.C. lens | 16 | `film_in_135`, `film_out_data`, `hand_mech`, `lamp_light_in_optical`, `meter_out_data`, `power_in_4lr44` … | 2.3.1 |
| `cash_register_kami` | Mechanical counter register | 42 |  | 1.0.0 |
| `ceramic_mug` | Ceramic mug 330 ml | 7 | `coffee_in_fluid`, `contents_fluid`, `cup_mech`, `mass_mech`, `pour_fluid`, `wall_thermal` … | 1.1.0 |
| `channellock_420` | CHANNELLOCK 420 9.5-inch straight jaw tongue & groove pliers | 6 | `hand_mech`, `jaws_mech`, `torque_out_mech`, `workpiece_mech` | 2.2.0 |
| `clothes_peg` | Wooden clothes peg 72 mm | 4 | `grip_mech`, `hand_mech_in`, `jaws_mech_in`, `load_mech_in`, `mass_mech` | 1.1.0 |
| `compact_cassette_c60` | C60 compact cassette (plain label) | 7 | `cassette_out_mech`, `transport_in_mech` | 1.1.0 |
| `compact_umbrella` | Compact umbrella | 5 | `hand_mech`, `mass_mech`, `rain_in_fluid`, `runoff_out_fluid`, `wind_in_fluid` | 1.0.0 |
| `dice_d6_casino` | Precision casino die, 3/4 in | 10 | `edge_mech`, `roll_out_data`, `weight_mech` | 2.1.1 |
| `door_lever_handle` | Door lever handle on rose | 3 | `door_mech`, `hand_mech`, `sound_out_acoustic`, `strike_in_mech` | 1.0.0 |
| `duncan_imperial` | Duncan Imperial yo-yo (translucent blue) | 3 | `string_mech`, `yoyo_mech` | 2.2.1 |
| `duralex_picardie` | Duralex Le Picardie 25 cl tumbler (clear, ref. 1027A) | 9 | `coffee_fluid_in`, `contents_fluid`, `cup_mech`, `mass_out_mech`, `pour_in_fluid`, `wall_thermal` | 1.1.0 |
| `estwing_e3_16c` | Estwing E3-16C 16 oz curved claw hammer | 5 |  | 1.4.0 |
| `etch_a_sketch` | Etch A Sketch Magic Screen No. 505 | 3 | `stylus_mech` | 2.2.1 |
| `fender_strat` | Fender American Vintage II 1957 Stratocaster, 2-Color Sunburst | 27 | `instrument_out_trs635`, `jack_probe`, `sound_out_acoustic`, `weight_mech` | 2.2.1 |
| `fiskars_classic` | Fiskars Classic universal scissors 21 cm | 5 |  | 1.5.0 |
| `flos_arco` | Flos Arco floor lamp (E27, F0300000) | 3 | `light_out_optical`, `power_in_cee7_7` | 2.2.0 |
| `frisbee_pro` | Wham-O Frisbee Pro Classic | 10 | `diameter_mech`, `flight_out_data`, `height_mech`, `onto_mech`, `rim_mech`, `weight_mech` | 2.1.0 |
| `garden_hose_nozzle` | Garden hose spray gun | 6 | `mass_mech`, `spray_out_fluid`, `supply_in_fluid` | 1.1.1 |
| `garlic_press` | Garlic press | 8 | `garlic_mech`, `hand_mech_in`, `mass_mech`, `plunger_mech` | 1.0.0 |
| `gras_205` | Lampe Gras 205 articulated wall lamp, black body, conic Raw Copper shade (DCW éditions) | 9 | `cord_probe`, `light_out_optical`, `mass_mech`, `mount_in_mech`, `power_in_cee7_7`, `wall_mech` | 3.2.0 |
| `hasselblad_500cm` | Hasselblad 500C/M (chrome) with Planar C 80 mm f/2.8, A12 and focusing hood | 14 | `exposure_out_data`, `lamp_light_in_optical`, `scene_light_in_optical` | 2.3.1 |
| `hohner_marine_band` | Hohner Marine Band 1896 Classic (C) | 3 |  | 1.2.0 |
| `hole_punch_2` | Two-hole paper punch 80 mm (25 sheets) | 5 | `body_mech`, `confetti_mech`, `hand_mech`, `paper_mech_in`, `stack_mech` | 1.0.0 |
| `hourglass_3min` | 3-minute sand timer (egg timer) | 1 | `done_out_data`, `hand_mech`, `orientation_mech` | 2.2.0 |
| `jielde_signal` | Jieldé Signal SI333 desk lamp | 7 | `light_out_optical`, `power_in_cee7_7` | 2.2.0 |
| `kaiser_idell_6631` | KAISER idell 6631-T Luxus table lamp, black (Fritz Hansen) | 6 | `cord_probe`, `light_out_optical`, `power_in_cee7_7` | 2.2.0 |
| `kala_ka15s` | Kala KA-15S satin mahogany soprano ukulele | 16 | `nut_mech`, `sound_out_acoustic`, `weight_mech` | 2.2.1 |
| `kendama` | Kendama, JKA competition standard (beech, red tama) | 5 | `hand_mech`, `score_out_data`, `tama_mech`, `weight_mech` | 2.3.0 |
| `kitchen_tongs` | Kitchen tongs 30 cm | 5 | `grip_mech`, `hand_mech_in`, `held_mech`, `item_mech_in`, `mass_mech` | 1.0.0 |
| `knipex_cobra` | KNIPEX Cobra 87 01 250 water pump pliers | 5 | `hand_mech`, `jaws_mech`, `workpiece_mech`, `workpiece_mech_in` | 2.2.0 |
| `kodak_brownie_hawkeye` | Kodak Brownie Hawkeye Camera (original 1949 model) | 7 | `exposure_out_data`, `lamp_light_in_optical`, `scene_light_in_optical` | 2.1.1 |
| `kodak_instamatic100` | Kodak Instamatic 100 Camera (1963) | 12 | `exposure_out_data`, `lamp_light_in_optical`, `scene_light_in_optical` | 2.2.1 |
| `kodak_trix_135` | Kodak Tri-X 400 135-36 film cartridge | 7 | `cartridge_out_135`, `gate_in_data`, `shutter_in_data` | 1.2.1 |
| `lamy_safari` | LAMY safari fountain pen (red, nib M) | 7 | `ink_line_out_data`, `trace_mech` | 2.3.2 |
| `leatherman_wave` | Leatherman Wave+ | 18 | `cutter_mech`, `jaws_mech`, `wire_mech` | 2.1.0 |
| `lego_brick_2x4` | LEGO brick 2 x 4 (3001), two bricks | 1 | `stack_mech` | 2.1.1 |
| `leica_m3` | Leica M3 (double stroke) with collapsible Summicron 5 cm f/2 | 12 | `exposure_out_data`, `lamp_light_in_optical`, `scene_light_in_optical` | 2.1.1 |
| `leitz_5008` | Leitz 5008 NeXXt metal office hole punch (black) | 5 | `body_mech`, `confetti_mech`, `hand_mech`, `paper_mech_in`, `stack_mech` | 2.4.1 |
| `lettera32` | Olivetti Lettera 32 portable typewriter | 56 | `page_out_data`, `signature_in_data` | 2.2.2 |
| `littmann_classic3` | 3M Littmann Classic III stethoscope | 7 | `chest_in_data`, `sound_out_acoustic` | 2.1.0 |
| `lp_record_12in` | 12 in LP record (plain label) | 6 | `platter_in_mech`, `record_out_mech` | 1.2.0 |
| `luxo_l1` | Luxo L-1 (current Glamox/Luxo classic, clamp, black) | 7 | `light_out_optical`, `power_in_cee7_16` | 2.1.0 |
| `magic_8_ball` | Magic 8 Ball | 3 | `answer_out_data`, `hand_mech`, `orientation_mech` | 2.3.0 |
| `maglite_2d` | Maglite 2-Cell D (incandescent) | 4 | `power_in_lr20` | 1.3.0 |
| `master_lock_3` | Master Lock No. 3 laminated steel padlock | 6 | `shackle_mech` | 2.2.2 |
| `matchbox_bluebird` | Lesney Matchbox 1-75 No. 5a London Bus (1954) | 6 | `length_mech`, `motion_mech`, `weight_mech`, `width_mech` | 2.1.0 |
| `mitutoyo_500_196` | Mitutoyo ABSOLUTE Digimatic caliper 500-196-30 | 6 | `jaws_mech`, `jaws_mech_od`, `power_in_sr44` | 2.1.1 |
| `mixer_tap` | Single-lever basin mixer tap | 6 | `cold_in_fluid`, `deck_mech`, `hot_in_fluid`, `water_out_fluid` | 1.0.0 |
| `moleskine_classic` | Moleskine Classic Notebook, hard cover, Large, ruled | 11 | `ballpoint_line_in_data`, `fountain_line_in_data`, `pages_out_data`, `weight_mech` | 1.2.1 |
| `mondaine_classic` | Mondaine Official Swiss Railways Classic 40 mm (A660.30360.16SBB) | 13 | `cell_probe`, `power_in_sr626`, `reference_in_data`, `time_out_data` | 1.0.2 |
| `montblanc_149` | Montblanc Meisterstück 149 fountain pen (black, gold-coated, 18 K nib M) | 12 | `ink_line_out_data`, `lamp_light_in_optical`, `trace_mech`, `weight_mech` | 2.0.1 |
| `music_box_18` | Sankyo 18-note wind-up musical movement (Fuer Elise) | 2 | `lid_mech`, `sound_out_acoustic`, `tempo_mech` | 2.1.1 |
| `neon_clock_kami` | Pink neon diner clock | 8 |  | 1.0.0 |
| `newtons_cradle` | Newton's cradle (Eisco PH0349ECB, red wood base) | 4 | `sound_out_acoustic`, `timer_in_data` | 2.1.0 |
| `nikon_f` | Nikon F (chrome, eye-level finder) with NIKKOR-S Auto 1:2 f=5cm | 16 | `film_out_data`, `finder_image_optical`, `flash_sync_iso519`, `hand_mech`, `lamp_light_in_optical`, `scene_light_in_optical` | 2.0.1 |
| `noguchi_akari_1a` | Akari 1A table lamp (Isamu Noguchi, Vitra) | 3 | `cord_probe`, `lamp_out_e27`, `light_out_optical`, `power_in_cee7_16` | 2.2.0 |
| `office_scissors` | Office scissors 210 mm | 5 | `cut_mech`, `hand_mech`, `paper_mech_in` | 1.1.0 |
| `olivetti_valentine` | Olivetti Valentine portable typewriter | 60 |  | 1.1.1 |
| `olympus_om1` | Olympus M-1 / OM-1 35 mm SLR with G.Zuiko Auto-S 50 mm f/1.4 | 17 | `exposure_out_data`, `lamp_light_in_optical`, `power_in_mr9`, `scene_light_in_optical` | 2.0.1 |
| `omega_speedmaster` | Omega Speedmaster Professional Moonwatch (cal. 1861, hesalite) | 7 | `reference_in_data`, `time_out_data` | 2.0.1 |
| `opinel_no8` | Opinel N°08 Carbone | 4 |  | 1.4.0 |
| `panthella` | Panthella table lamp (Verner Panton, Louis Poulsen) | 3 | `cord_probe`, `lamp_out_e27`, `light_out_optical`, `mass_out_mech`, `power_in_cee7_16` | 1.4.0 |
| `parker_jotter` | Parker Jotter ballpoint (stainless steel CT) | 5 | `ink_line_out_data`, `trace_mech` | 2.1.0 |
| `pepper_mill` | Pepper mill 22 cm (turned beech, carbon-steel burr, top-knob grind setting) | 7 | `ground_mech`, `hand_mech`, `mill_mech`, `turn_load_mech` | 1.1.0 |
| `ph5` | Louis Poulsen PH 5 pendant, White Classic | 3 | `light_out_optical`, `mount_in_mech`, `power_in_terminals` | 3.4.0 |
| `polaroid_onestep` | Polaroid OneStep Land Camera (rainbow, 1977) | 7 | `exposure_out_data`, `lamp_light_in_optical`, `power_in_integral`, `scene_light_in_optical` | 2.0.0 |
| `polaroid_sx70` | Polaroid SX-70 Land Camera (folding SLR instant camera) | 8 | `exposure_out_data`, `lamp_light_in_optical`, `power_in_integral`, `scene_light_in_optical` | 2.1.0 |
| `polaroid_sx70_film` | Polaroid SX-70 Land Film pack | 7 | `exposure_in_data`, `power_out_integral`, `print_out_data` | 1.1.0 |
| `radiator_trv` | Radiator thermostatic valve | 7 | `body_out_thermal`, `radiator_out_fluid`, `room_in_thermal`, `sensor_air_in_fluid`, `supply_in_fluid`, `tailpiece_mech` | 1.0.1 |
| `radio_flyer_18` | Radio Flyer No. 18 Classic Red Wagon | 9 | `cargo_mech`, `kettle_mech`, `load_mech`, `pull_mech` | 2.0.1 |
| `rayban_wayfarer` | Ray-Ban Original Wayfarer RB2140 (50-22) | 9 | `lens_optical`, `light_in_optical` | 2.0.0 |
| `rolleiflex_28f` | Rolleiflex 2.8 F twin-lens reflex (Carl Zeiss Planar 80 mm f/2.8) | 17 | `exposure_out_data`, `lamp_light_in_optical`, `scene_light_in_optical` | 2.2.0 |
| `rotring_600` | rOtring 600 mechanical pencil 0.5 mm (black) | 8 |  | 1.2.2 |
| `rubiks_cube` | Rubik's Cube 3x3x3 (Ideal Toy Corp., 1980) | 12 | `cube_out_data`, `timer_in_data` | 2.1.0 |
| `salter_kitchen_scale` | Salter 022 Dietary mechanical kitchen scale (500 g x 5 g) | 6 | `cup_fluid`, `pan_mech`, `poured_mech` | 2.1.1 |
| `scotch_c38` | 3M Scotch C38 desktop tape dispenser (black) with Scotch Magic Tape | 6 | `roll_mech`, `seal_mech`, `strip_out_data`, `weight_mech` | 2.0.1 |
| `sculta_hinge` | Sculta rigid-stack hinge | 1 |  | 1.0.0 |
| `silva_ranger` | Silva Ranger 515 CL mirror sighting compass | 11 | `bearing_out_data`, `clino_mech` | 2.0.1 |
| `singer_221` | Singer 221 Featherweight portable sewing machine | 8 | `cord_probe`, `power_in_nema1_15`, `seam_mech` | 2.1.1 |
| `slinky` | Slinky (original metal) | 4 | `mass_mech`, `stair_mech` | 3.1.0 |
| `soap_pump_dispenser` | Soap pump dispenser | 5 | `mass_mech`, `refill_fluid_in`, `soap_out_fluid` | 1.1.0 |
| `spirograph` | Spirograph (Denys Fisher / Kenner set) | 8 | `hand_mech`, `pattern_out_data`, `pen_mech`, `pen_trace_mech` | 3.1.0 |
| `staedtler_mars_lumograph` | Staedtler Mars Lumograph 100 HB drawing pencil | 7 | `hand_mech`, `pencil_mech`, `point_mech`, `sharpened_in_mech` | 1.1.0 |
| `stanley_no4` | Stanley Bailey No. 4 smooth plane (1949 catalogue type) | 6 | `sole_mech`, `workpiece_mech` | 2.0.0 |
| `stanley_powerlock` | Stanley PowerLock 25 ft tape rule | 7 | `blade_mech` | 2.1.1 |
| `staunton_king` | Staunton chess king, House of Staunton Professional Series 3.75 in | 6 | `base_mech`, `weight_mech` | 2.1.1 |
| `swingline_747` | Swingline 747 Classic desk stapler (black) | 5 | `paper_in_mech`, `stack_mech` | 3.0.1 |
| `swiss_railway_clock` | Swiss railway clock (Mondaine Official Swiss Railways wall clock 25 cm) | 8 | `power_in_lr6`, `reference_in_data`, `time_out_data` | 2.1.0 |
| `tedco_gyroscope` | Tedco Original Gyroscope | 8 | `frame_mech`, `rotor_mech`, `sound_out_acoustic`, `spin_out_data`, `weight_mech` | 2.1.1 |
| `tin_can_300x407` | 300 x 407 food can, plain label | 7 | `can_mech`, `food_fluid`, `lid_in_mech`, `opener_in_mech`, `weight_mech` | 1.1.0 |
| `trigger_spray_bottle` | Trigger spray bottle | 6 | `mass_mech`, `pour_fluid`, `refill_fluid_in`, `spray_out_fluid` | 1.1.0 |
| `victorinox_spartan` | Victorinox Spartan | 9 | `can_mech`, `cork_mech`, `tools_mech` | 2.0.1 |
| `viewmaster_g` | View-Master Model G stereo viewer (Sawyer's, beige) | 4 | `light_in_optical`, `view_optical` | 2.1.0 |
| `vise_grip_10wr` | IRWIN VISE-GRIP The Original 10WR curved jaw locking pliers with wire cutter | 5 | `hand_mech`, `jaws_mech`, `workpiece_mech` | 2.1.0 |
| `wera_kraftform` | Wera Kraftform Plus 350 PH 2 x 100 screwdriver (Lasertip) | 9 | `hand_mech`, `tip_mech`, `vise_mech`, `workpiece_mech` | 3.1.0 |
| `westclox_big_ben` | Westclox Big Ben alarm clock (Style 6, 1949-1956; ivory Chime Alarm) | 8 | `reference_in_data`, `time_out_data` | 2.1.2 |
| `whistling_kettle` | Whistling kettle 2.5 L | 7 | `base_thermal`, `contents_fluid`, `heat_in_thermal`, `pour_fluid`, `steam_out_fluid`, `water_fill_fluid` … | 1.0.0 |
| `window_handle` | Tilt-and-turn window handle | 4 | `frame_in_mech`, `sash_mech`, `sound_out_acoustic` | 1.0.1 |
| `wine_bottle_bordeaux` | Bordeaux wine bottle 75 cl, natural cork, plain label | 6 | `cork_in_mech`, `cork_mech`, `weight_mech`, `wine_fluid` | 1.1.0 |
| `wittner_taktell` | Wittner Taktell Piccolo (series 830, orange 830231) | 4 | `beat_out_data`, `sync_in_data` | 2.0.1 |
| `zippo_classic` | Zippo Classic Brushed Chrome (model 200) | 5 | `flame_thermal`, `thermocouple_probe` | 2.2.1 |

## tools (10)

| id | Objeto | Controls | Ports | Versión |
|---|---|---|---|---|
| `combination_pliers_180` | Combination pliers 180 mm, VDE insulated (ISO 5746 / IEC 60900) | 8 | `hand_mech`, `head_probe`, `jaws_mech`, `live_part_probe`, `workpiece_mech`, `workpiece_mech_in` | 1.0.0 |
| `combination_spanner_13` | Combination spanner 13 mm | 10 | `counterhold_mech_in`, `jaws_mech`, `mass_mech` | 1.0.0 |
| `f_clamp_300` | F-clamp 200 x 80 mm | 5 | `jaws_mech`, `jaws_mech_in`, `load_mech_in`, `mass_mech` | 1.1.0 |
| `hacksaw_300` | Hacksaw 300 mm | 7 | `blade_mech`, `mass_mech`, `work_mech_in` | 1.0.0 |
| `hex_key_set` | Hex key set 1.5-6 mm in holder (8 pieces) | 6 | `drive_mech`, `gauge_mech`, `mass_mech`, `socket_in_mech` | 2.1.0 |
| `ratchet_half_inch` | Ratchet 1/2 in, 72 teeth | 9 | `counterhold_mech_in`, `drive_mech`, `mass_mech` | 1.1.0 |
| `snap_knife_18` | Snap-off utility knife 18 mm | 7 | `blade_mech`, `length_mech_in`, `mass_mech` | 1.1.0 |
| `soldering_iron_60w` | Soldering iron 40 W with stand (kit) | 9 | `load_probe`, `plug_pins_probe`, `power_in_bs1363`, `tip_probe`, `tip_thermal`, `work_mech_in` | 1.0.1 |
| `spirit_level_600` | Spirit level 600 mm, 3 vials | 5 | `mass_mech`, `profile_mech`, `reading_out_data`, `surface_mech_in` | 1.1.0 |
| `wood_chisel_20` | Bevel-edge wood chisel 3/4 in (19 mm), impact handle | 8 | `blade_mech`, `depth_mech_in`, `mass_mech`, `strike_mech_in` | 1.0.0 |

## transport (1)

| id | Objeto | Controls | Ports | Versión |
|---|---|---|---|---|
| `bike_lights_usb` | Bike light set, front + rear (USB) | 11 | `light_out_optical`, `light_out_optical_2`, `mount_in_mech`, `mount_in_mech_2`, `power_in_usbpwr`, `power_in_usbpwr_2` … | 1.0.0 |

## utility (33)

| id | Objeto | Controls | Ports | Versión |
|---|---|---|---|---|
| `util_battery_4lr44` | 4LR44 battery (4LR44 (PX28A) 6 V alkaline stack) | 4 | `load_in_probe`, `power_out_4lr44` | 1.0.1 |
| `util_battery_6lr61` | 6LR61 battery (9 V (PP3) alkaline) | 4 | `load_in_probe`, `power_out_6lr61` | 1.0.1 |
| `util_battery_cr2016` | CR2016 battery (CR2016 lithium coin) | 4 | `load_in_probe`, `power_out_cr2016` | 1.0.1 |
| `util_battery_cr2032` | CR2032 battery (CR2032 lithium coin) | 4 | `load_in_probe`, `power_out_cr2032` | 1.0.1 |
| `util_battery_lr03` | LR03 battery (AAA alkaline) | 4 | `load_in_probe`, `power_out_lr03` | 1.0.1 |
| `util_battery_lr20` | LR20 battery (D alkaline) | 4 | `load_in_probe`, `power_out_lr20` | 1.0.1 |
| `util_battery_lr44` | LR44 battery (LR44 (AG13) alkaline button) | 4 | `load_in_probe`, `power_out_lr44` | 1.0.1 |
| `util_battery_lr6` | LR6 battery (AA alkaline) | 4 | `load_in_probe`, `power_out_lr6` | 1.0.1 |
| `util_battery_mr9` | MR9 battery (MR9 (PX625) mercury, 1.35 V) | 4 | `load_in_probe`, `power_out_mr9` | 1.0.1 |
| `util_battery_pack_82001a` | HP 82001A NiCd pack (3 x AA) 3.75 V 500 mAh | 4 | `load_in_probe`, `power_out_pack` | 1.0.1 |
| `util_battery_pack_bmc3` | Nokia BMC-3 NiMH pack 3.6 V 900 mAh | 4 | `load_in_probe`, `power_out_pack` | 1.0.1 |
| `util_battery_pack_startac` | Motorola StarTAC standard NiMH pack 3.6 V | 4 | `load_in_probe`, `power_out_pack` | 1.0.1 |
| `util_battery_r6` | R6 battery (AA zinc-carbon) | 4 | `load_in_probe`, `power_out_r6` | 1.0.1 |
| `util_battery_sr1130` | SR1130 battery (SR1130 (390) silver oxide button) | 4 | `load_in_probe`, `power_out_sr1130` | 1.0.1 |
| `util_battery_sr44` | SR44 battery (SR44 (357) silver oxide button) | 4 | `load_in_probe`, `power_out_sr44` | 1.0.1 |
| `util_din8_to_rca` | 8-pin DIN to RCA A/V cable (utility) | 1 | `av_in_din8`, `video_out_rca` | 1.0.2 |
| `util_mains_120v_60hz` | Mains supply 120 V 60 Hz (North America (IEC 60038 / ANSI C84.1 120 V)) | 3 | `load_in_probe`, `power_out_nema5_15` | 1.0.2 |
| `util_mains_230v_50hz` | Mains supply 230 V 50 Hz (Europe / UK (IEC 60038 230 V)) | 3 | `load_in_probe`, `power_out_bs1363`, `power_out_cee7_3`, `power_out_cee7_5` | 1.0.2 |
| `util_pal_i_to_ntsc_m` | PAL-I to NTSC-M standards converter (utility) | 2 | `rf_in_rca`, `rf_out_f` | 1.0.1 |
| `util_plug_nema_to_cee` | Travel plug adapter NEMA to CEE 7 (utility) | 1 | `power_in_cee7_16`, `power_out_nema5_15` | 1.0.2 |
| `util_pots_exchange` | Telephone exchange, RJ11 to BS 6312 (utility) | 1 | `line_in_rj11`, `line_out_bs6312` | 1.0.2 |
| `util_psu_atari_2600` | Atari 2600 AC adapter role (Atari CO10472: 120 V 60 Hz in, 9 V DC 500 mA, tip positive) | 3 | `input_probe`, `load_in_probe`, `power_in_nema1_15`, `power_out_ts35dc` | 1.0.1 |
| `util_psu_iphone_usb` | iPhone USB power adapter role (Apple A1265: 100-240 V in, 5 V DC 1 A USB) | 3 | `input_probe`, `load_in_probe`, `power_in_nema1_15`, `power_out_usbpwr` | 1.0.1 |
| `util_psu_megadrive` | Mega Drive AC adapter role (Sega MK-1602-50: 230 V 50 Hz in, 9 V DC 1.2 A, centre negative) | 3 | `input_probe`, `load_in_probe`, `power_in_cee7_16`, `power_out_dc` | 1.0.1 |
| `util_psu_nes` | NES AC adapter role (Nintendo NES-002: 120 V 60 Hz in, 9 V AC 1.3 A out) | 3 | `input_probe`, `load_in_probe`, `power_in_nema1_15`, `power_out_nespwr` | 1.0.1 |
| `util_psu_nokia_acp7` | Nokia charger role (ACP-7E: 230 V 50 Hz in, 3.7 V DC 355 mA, 3.5 mm pin) | 3 | `input_probe`, `load_in_probe`, `power_in_cee7_16`, `power_out_dc` | 1.0.1 |
| `util_psu_zx_spectrum` | ZX Spectrum PSU role (Sinclair UK1400: 240 V 50 Hz in, 9 V DC 1.4 A unregulated, centre negative) | 3 | `input_probe`, `load_in_probe`, `power_in_bs1363`, `power_out_dc` | 1.0.1 |
| `util_rca_to_f` | RCA to F RF adapter (utility) | 2 | `rf_in_rca`, `rf_out_f` | 1.0.0 |
| `util_riaa_preamp` | RIAA phono preamplifier (utility) | 1 | `line_out_trs35`, `phono_in_din5`, `phono_in_rca` | 1.0.1 |
| `util_transformer_230_120` | Step-down transformer 230 V to 120 V (utility; 300 VA, 50 Hz stays 50 Hz) | 3 | `input_probe`, `load_in_probe`, `power_in_cee7_7`, `power_out_nema5_15` | 1.0.1 |
| `util_trs635_to_trs35` | 6.35 mm to 3.5 mm audio cable (utility) | 1 | `line_in_trs635`, `line_out_trs35` | 1.0.2 |
| `util_tv_game_switch` | TV / GAME RF switch box (utility) | 1 | `antenna_in_f`, `rf_in_rca`, `rf_out_f` | 1.0.1 |
| `util_usb_hid_to_mac_mouse` | USB HID to Macintosh mouse adapter (utility) | 1 | `hid_in_usb_a`, `mouse_out_de9` | 1.0.2 |
