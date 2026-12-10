# Uni Desk

AI chatbot for university Q&A with source citations and live staff handoff.

[Try the demo](https://uni-desk.myowin.dev/) · [Developer guide](https://uni-desk.myowin.dev/developers)

<img src="public/guide/student-answer-light.webp" width="720" alt="Student chat answers a question about a University of Bath course and cites the Discover Uni sample.">

## Why I built this

A friend was building a platform where universities could upload their datasets and students could ask questions about them in an AI chat. I built the first version of Uni Desk as a prototype to show him which technologies could support the idea and what the experience could look like.

I later turned the prototype into a self-serve demo. Visitors can start a temporary workspace and switch between Student and Staff views to explore the workflow. A separate Super Admin console lets me maintain the shared source catalog and monitor activity across workspaces.

## Try the demo

Start a one-hour workspace without an account or subscription.

1. In **Staff view**, open **Sources** and preview the Discover Uni sample.
2. In **Student view**, ask how long BA Education with Psychology takes at the University of Bath. Check the source under the reply.
3. In **Staff view**, upload a sample spreadsheet. If **Import website** is available, you can use it to add a public university page.
4. Ask another question in **Student view**, then open **Dashboard** in **Staff view** to review the activity.

[Follow the screenshot walkthrough](https://uni-desk.myowin.dev/#practice)

## Contributing

If a feature behaves unexpectedly, a guide is unclear or you have an idea for Uni
Desk, [open an issue](https://github.com/myowinthein/uni-desk/issues/new/choose).

Documentation fixes and pull requests are also welcome.
To set up Uni Desk locally and test your changes, see the
[developer guide](https://uni-desk.myowin.dev/developers).

## License

Uni Desk’s code is licensed under the [MIT License](LICENSE). © 2026 Myo Win Thein.

For third-party dataset attribution, see the [sample data notes](docs/development.md#source-catalog-and-sample-data).

<!-- last-reviewed: a66b685419693720a9e685aab2a215b5bdbd0a97 -->
