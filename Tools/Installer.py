# Settings consumed by dmgbuild. Native Finder icons sit over the background.
files = [defines["app"]]
symlinks = {"Applications": "/Applications"}
format = "UDZO"
filesystem = "HFS+"
# Finder counts the title bar in the frame. Leave all 360 points of the
# background visible below it, including the second line of instructions.
window_rect = ((230, 170), (660, 392))
icon_locations = {"BranchTrace.app": (156, 170), "Applications": (504, 170)}
icon_size = 104
text_size = 14
background = defines["background"]
# Let Finder display the system's preferred extension. SetFile would alter
# the signed bundle's FinderInfo and fail strict code signature verification.
show_toolbar = show_sidebar = show_status_bar = show_pathbar = False
