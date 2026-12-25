"""Protocol 6 must retain the owner and exact names of property methods."""
from p5_shared import TESTS,Path,sys,save,extract

def run(out):
    dest=Path(out).resolve()
    dest.mkdir(parents=True)
    raw,events,issues=extract(TESTS/'p6_recording')
    assert not issues,issues
    fields={}
    literals=[]
    for row in events:
        for event in row['events']:
            if event['op']=='write_start' and event['function_name']=='@implicit_new':
                fields[row['path']]=event['accessors']
            elif event['op']=='add_or_get_constant':
                literals.append(event['constant'].get('v'))
    save(dest/'accessors.json',fields)
    assert fields=={'res://base.gd':{'limit':{'get':'read_limit'}},
                    'res://sample.gd':{'speed':{'get':'read_speed','set':'write_speed'},'slots':{'set':'set_slots'}}},fields
    assert "a\x04b\x1ec\x85d\u2028e\u2029f" in literals,literals
    print('named accessors',fields,'and control characters round-trip')

if __name__=='__main__':run(sys.argv[1])
