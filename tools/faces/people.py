"""Everybody's face, in the order of LOOKS in src/client/human.ts."""

CALM = {'mouth-corner-puller': 0.16, 'mouth-elevation': 0.12}

PEOPLE = [
    # Bram and Hale: long face, kind eyes.
    dict(woman=False, age=0.12, roots=dict(caucasian=1), strong=0.15, head_oval=0.4, nose_scale_vert=0.1, nose_hump=0.2, chin_width=0.2, eyes_scale=0.5, eyes_height2=0.2, feel=CALM),
    # Nan and Pip.
    dict(woman=True, age=0.0, roots=dict(caucasian=1), heavy=0.05, head_oval=0.4, eyes_scale=0.55, eyes_height2=0.2, nose_scale_vert=-0.25, nose_point=0.35, nose_scale_horiz=-0.2, mouth_scale_horiz=0.2, cheek_bones=0.3, feel={**CALM, 'mouth-corner-puller': 0.26}),
    # Osric and Joss.
    dict(woman=False, age=0.24, roots=dict(african=1), strong=0.3, heavy=0.1, head_square=0.3, chin_width=0.3, cheek_bones=0.4, eyes_scale=0.4, eyes_height2=0.2, feel=CALM),
    # Aldith.
    dict(woman=True, age=0.04, roots=dict(african=0.85, caucasian=0.15), heavy=-0.15, head_oval=0.5, eyes_scale=0.5, eyes_height2=0.2, cheek_bones=0.6, chin_triangle=0.3, nose_scale_horiz=-0.3, mouth_scale_vert=-0.3, neck_scale_horiz=-0.2, feel=CALM),
    # Wilkin, Tam and Gant.
    dict(woman=False, age=0.05, roots=dict(caucasian=0.65, asian=0.35), strong=0.3, head_diamond=0.3, eyes_scale=0.45, eyes_height2=0.2, chin_width=0.2, cheek_bones=0.35, nose_hump=0.15, feel=CALM),
    # Maud.
    dict(woman=True, age=0.04, roots=dict(asian=1), head_oval=0.4, eyes_scale=0.5, eyes_height2=0.2, nose_scale_horiz=-0.2, mouth_scale_horiz=0.2, cheek_volume=0.15, feel={**CALM, 'mouth-corner-puller': 0.24}),
    # Sedge, the oldest.
    dict(woman=False, age=0.62, roots=dict(caucasian=1), heavy=-0.1, nose_scale_vert=0.2, nose_hump=0.35, head_oval=0.4, eyes_scale=0.35, eyes_height2=0.2, feel=CALM),
    # Edda, and Rowan Pike.
    dict(woman=True, age=0.06, roots=dict(caucasian=0.5, asian=0.2, african=0.3), strong=0.2, eyes_scale=0.5, eyes_height2=0.2, cheek_bones=0.45, mouth_scale_horiz=0.15, head_oval=0.2, feel=CALM),
    # Averil, who hasn't slept much.
    dict(woman=True, age=0.22, roots=dict(caucasian=1), heavy=-0.35, head_oval=0.5, cheek_bones=0.7, eyes_scale=0.55, eyes_height2=0.2, nose_scale_vert=0.05, nose_scale_horiz=-0.25, chin_triangle=0.3, feel=CALM),
]
