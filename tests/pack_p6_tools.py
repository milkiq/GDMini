"""Bundle the pinned Godot 4.8 toolchain separately from the portable SDK."""
from pack_p2_tools import pack

if __name__=='__main__':
    pack(protocol=6,recorder_dir='recorders/4.8-p6-v6-accessors',phase='p6')
