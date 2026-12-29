from app.engine.spoken import REST, aloud


def test_marks_are_not_read_out() -> None:
    text = "**Friday** is full.\n- Call [Sam](https://x.dev/a)\n- See https://y.dev/b"
    assert aloud(text) == "Friday is full. Call Sam See the link"


def test_a_long_answer_ends_at_a_sentence_and_says_there_is_more() -> None:
    said = aloud("One two. " * 20)
    assert said.count("One two.") == 6
    assert said.endswith(REST)


def test_bangla_sentences_count_too() -> None:
    assert aloud("কাল মিটিং আছে। তারপর ফ্রি।") == "কাল মিটিং আছে। তারপর ফ্রি।"
