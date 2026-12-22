# Birthday Quiz

A live party quiz about a person (often a birthday person). A Host prepares a Quiz in advance and runs it at the party, showing it on a beamer while Players answer on their phones.

## Language

### People

**Host**:
The person who prepares a Quiz at home and runs it at the party.
_Avoid_: Admin, quizmaster, organizer

**Subject**:
The person the Quiz is about, who may be a birthday person.
_Avoid_: Birthday person, honoree

**Player**:
A party guest who joins a running Game on their phone and answers Questions.
_Avoid_: Guest, participant, user

**Alias**:
A funny name paired with an icon, assigned randomly to a Player on joining and never shared by two Players in a Game. The Host can author Aliases in the Quiz; when those run out, Aliases are drawn from a built-in pool of random names and icons. Players reveal themselves by speaking up.
_Avoid_: Nickname, username, avatar

**Alias Set**:
A named list of Aliases that comes with the app, such as Allgäu. The Host can copy one into a Quiz's Host-authored Aliases, which adds every Alias whose name the Quiz does not have yet; after that the copies are ordinary Host-authored Aliases. Its name is never translated.
_Avoid_: Alias list, alias template, alias pool

**Team**:
A couple or group that joins as one Player, on one device, under a single Alias. It answers and scores as a single Player.
_Avoid_: Group, couple, duo

### Content

**Quiz**:
The persistent template a Host prepares in advance: its Questions, its number of Ad Hoc Questions, its Host-authored Aliases and its Language. Starting a Game creates an instance from it.
_Avoid_: Template game, Game (a Game is one run of a Quiz)

**Question**:
A prepared item in a Quiz with question text, zero or more Pictures, answer options and a correct answer. It is either multiple choice or true/false.
_Avoid_: Prepared question, item

**Picture**:
A photo the Host attaches to a Question. The Presenter Screen arranges a Question's Pictures by itself, like prints in a photo book around the question text; the Host chooses which Pictures, never where they go.
_Avoid_: Image, photo, background picture

**Language**:
English or German, chosen by the Host when creating a Quiz and changeable later. It decides the language of everything Players and the audience see (Player View, Presenter Screen, built-in Alias pool, server messages) and of the Host editor inside the Quiz; the Host editor outside a Quiz follows the browser language. Host-authored content (Question texts, Aliases) is never translated. A Game copies the Language of its Quiz, so changing it affects only future Games.
_Avoid_: Locale, translation

**Ad Hoc Question**:
A numbered true/false slot ("True/False 1..n") whose text is not stored in the Quiz. The Host reads it aloud, so Players can contribute their own questions.
_Avoid_: Live question, free question

### Play

**Game**:
One live run of a Quiz at a party, created as a copy of the Quiz, with its own Players, answers and scores. Once finished it is read-only, apart from the Host revealing its Podium.
_Avoid_: Session, round, match

**Join Code**:
A short 6-digit number identifying a running or waiting Game, shown on the Presenter Screen so Players whose phones cannot scan the QR code can join by typing it. It is unique among unfinished Games and stops working once the Game is finished.
_Avoid_: Game ID, PIN, room code

**Presenter Screen**:
The view shown on the beamer: how to join (QR code, address and Join Code), who joined, the current Question, the correct answer, the Leaderboard and finally the winner.
_Avoid_: Host view, big screen

**Player View**:
The view each Player sees on their phone to join and answer.
_Avoid_: Client, mobile view

**Leaderboard**:
The ranking of Players by Score, shown by the Presenter Screen after every Question. Next to each Player it shows their Movement and the points they gained in the last Question. After the last Question it becomes the final Leaderboard, whose top three stand on a Podium.
_Avoid_: Scoreboard, ranking

**Movement**:
How many places a Player rose or fell on the Leaderboard because of the last Question (the most recently revealed one, prepared or Ad Hoc).
_Avoid_: Round change, delta, trend

**Callout**:
One of up to two highlights shown with a Leaderboard for the last Question: the **Biggest climber** (the Player whose Movement is the largest rise) and **Most points** (the Player who gained the most points). Any Player can be named, also one outside the top 10 or one who joined late. A Callout is left out when nobody qualifies, as on the first Leaderboard.
_Avoid_: Award, badge, highlight

**Podium**:
The top three places of the final Leaderboard, revealed one after another by the Host, third place first. Players with equal Scores share a place. It honours the best three at the end of the Game; it is not a surprise, as the final Leaderboard already shows who won.
_Avoid_: Winners' list, top three

**Score**:
The points a Player has collected. A correct answer earns points, and the faster the answer, the more points.
_Avoid_: Points total
