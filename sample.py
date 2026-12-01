"""Offline placeholder content, used only by `python build.py --sample` to preview the layout."""
import datetime as dt

LOREM = ("This is placeholder text so you can see how a full article sits on the Kindle page. "
         "In the real edition this space holds the article itself, fetched the morning it was "
         "published, so you can read the whole thing without wifi.")


def SAMPLE(tz):
    now = dt.datetime.now(dt.timezone.utc)
    art = lambda t, src, n: dict(title=t, source=src, link="https://example.com", summary=LOREM,
                                 body=[LOREM] * n)
    return dict(
        brain=[art("Sample: how the hippocampus replays the day while you sleep", "Neuroscience News", 5),
               art("Sample: a new look at attention in the adolescent brain", "ScienceDaily", 3)],
        world=[art("Sample: lead world story of the morning", "BBC News", 4)] +
              [dict(title=f"Sample brief number {i}", summary="One or two lines summarising the story.",
                    source="BBC News", link="https://example.com") for i in range(1, 5)],
        barca=dict(
            last=dict(when=now - dt.timedelta(days=3), done=True, league="LaLiga",
                      teams=[("home", "FC Barcelona", "3"), ("away", "Sample FC", "1")]),
            next=dict(when=now + dt.timedelta(days=4), done=False, league="Champions League",
                      teams=[("home", "Sample United", None), ("away", "FC Barcelona", None)]),
            news=[dict(title="Sample Barça headline one", source="Sample Sport"),
                  dict(title="Sample Barça headline two", source="Sample Sport")]),
        horoscope="Sample reading: your daily Aries horoscope appears here each morning.",
        reading=[art("Sample: an essay on memory, narrative and the self", "Aeon", 3),
                 dict(title="Sample: a short poem post", source="qalb and quill", link="https://example.com",
                      summary="", body=["placeholder first line\nplaceholder second line\nand a third, shorter",
                                        "a second stanza\nso you can see the line breaks"])],
    )
