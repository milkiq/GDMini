"""Optional self-contained Windows x64 build tools for the P5 SDK."""
from pack_p2_tools import pack

if __name__=='__main__':
    pack(protocol=5,recorder_dir='recorders/4.8-p5-v5',phase='p5')
