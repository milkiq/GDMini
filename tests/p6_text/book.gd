extends RichTextLabel

@export var payload: StoryCardData
@export var example: Button
@onready var title: RichTextLabel = %Heading

func _ready():
    title.text = payload.heading
    var record: Dictionary = payload.entries.first
    text = record.body
    visible_characters = 0

func step():
    visible_characters += 1

func skip():
    visible_characters = get_total_character_count()

func choice(use_template: bool) -> Button:
    var button: Button
    if use_template:
        button = example.duplicate(7) as Button
    else:
        button = Button.new()
    button.text = payload.heading
    return button
