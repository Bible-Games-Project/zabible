import type { Question, QuestionSet } from "./types";

// Question text is end-user content (Spanish). Format: [question, options, index of the right one].
type Row = [string, string[], number];

const make = (id: string, title: string, description: string, rows: Row[]): QuestionSet => ({
  id,
  title,
  description,
  builtin: true,
  updatedAt: 0,
  questions: rows.map(([text, options, correct]): Question => ({ text, options, correct })),
});

export const BUILTIN_SETS: QuestionSet[] = [
  make("builtin-genesis", "Génesis: los comienzos", "De la creación a José en Egipto", [
    ["¿En cuántos días creó Dios el mundo, según Génesis 1?", ["6 días", "7 días", "3 días", "40 días"], 0],
    ["¿Cómo se llamaba el primer hombre?", ["Adán", "Abel", "Abraham", "Noé"], 0],
    ["¿De qué parte de Adán formó Dios a Eva?", ["De una costilla", "De su mano", "De su cabello", "De su pie"], 0],
    ["¿Qué animal engañó a Eva en el jardín del Edén?", ["La serpiente", "El león", "El cuervo", "El lobo"], 0],
    ["¿Cómo se llamaban los dos primeros hijos de Adán y Eva?", ["Caín y Abel", "Jacob y Esaú", "Isaac e Ismael", "Pedro y Andrés"], 0],
    ["¿Cuántos días y noches llovió durante el diluvio?", ["40", "7", "12", "100"], 0],
    ["¿Qué ave volvió al arca con una hoja de olivo?", ["La paloma", "El cuervo", "El águila", "El gorrión"], 0],
    ["¿Qué señal puso Dios en el cielo como promesa después del diluvio?", ["El arcoíris", "Una estrella", "Una nube", "Un relámpago"], 0],
    ["¿Cómo se llama la torre que los hombres quisieron construir hasta el cielo?", ["La torre de Babel", "La torre de David", "La torre de Jericó", "La torre de Ur"], 0],
    ["¿Cómo se llamaba la esposa de Abraham?", ["Sara", "Rebeca", "Raquel", "Lea"], 0],
    ["¿Qué hijo tuvieron Abraham y Sara cuando ya eran ancianos?", ["Isaac", "Ismael", "Jacob", "José"], 0],
    ["¿Qué regalo especial le hizo Jacob a su hijo José?", ["Una túnica de colores", "Un anillo de oro", "Una espada", "Un camello"], 0],
    ["¿A qué país llevaron a José después de que sus hermanos lo vendieran?", ["Egipto", "Babilonia", "Asiria", "Grecia"], 0],
  ]),
  make("builtin-jesus", "La vida de Jesús", "Nacimiento, milagros y parábolas", [
    ["¿En qué ciudad nació Jesús?", ["Belén", "Nazaret", "Jerusalén", "Jericó"], 0],
    ["¿Cómo se llamaba la madre de Jesús?", ["María", "Marta", "Isabel", "Ana"], 0],
    ["¿Quién bautizó a Jesús en el río Jordán?", ["Juan el Bautista", "Pedro", "Andrés", "Elías"], 0],
    ["¿Dónde convirtió Jesús el agua en vino?", ["En una boda en Caná", "En el templo", "En una barca", "En el desierto"], 0],
    ["¿Cuántos apóstoles eligió Jesús?", ["12", "7", "10", "40"], 0],
    ["¿A qué se dedicaban Pedro y Andrés antes de seguir a Jesús?", ["Eran pescadores", "Eran carpinteros", "Eran pastores", "Eran soldados"], 0],
    ["¿Con cuántos panes dio de comer Jesús a cinco mil personas?", ["5 panes", "12 panes", "3 panes", "100 panes"], 0],
    ["¿Sobre qué caminó Jesús para llegar a la barca de sus discípulos?", ["Sobre el agua", "Sobre la arena", "Sobre un puente", "Sobre las rocas"], 0],
    ["¿Qué oración enseñó Jesús a sus discípulos?", ["El Padre Nuestro", "El Salmo 23", "El Cantar de los Cantares", "La oración de Jonás"], 0],
    ["¿Qué parábola habla de un hijo que vuelve a casa y su padre lo recibe con una fiesta?", ["El hijo pródigo", "El buen samaritano", "El sembrador", "Los talentos"], 0],
    ["¿Qué apóstol negó a Jesús tres veces?", ["Pedro", "Judas", "Tomás", "Juan"], 0],
    ["¿Al cabo de cuántos días resucitó Jesús?", ["Al tercer día", "Al segundo día", "Al séptimo día", "A los cuarenta días"], 0],
    ["¿Qué apóstol no creyó hasta ver las heridas de Jesús resucitado?", ["Tomás", "Pedro", "Mateo", "Felipe"], 0],
  ]),
  make("builtin-heroes", "Héroes del Antiguo Testamento", "Moisés, David, Daniel, Ester y más", [
    ["¿Quién extendió su vara para que Dios abriera el mar Rojo?", ["Moisés", "Aarón", "Josué", "Elías"], 0],
    ["¿En qué monte recibió Moisés los Diez Mandamientos?", ["El monte Sinaí", "El monte Carmelo", "El monte Sion", "El monte Ararat"], 0],
    ["¿Qué ciudad cayó después de que el pueblo diera vueltas a sus murallas?", ["Jericó", "Babilonia", "Nínive", "Damasco"], 0],
    ["¿Con qué venció David al gigante Goliat?", ["Con una honda y una piedra", "Con una espada", "Con una lanza", "Con un arco"], 0],
    ["¿Qué no debía cortarse Sansón para conservar su fuerza?", ["El cabello", "La barba", "Las uñas", "La túnica"], 0],
    ["¿A quién arrojaron al foso de los leones?", ["A Daniel", "A José", "A Jonás", "A Elías"], 0],
    ["¿Qué se tragó a Jonás cuando huía de Dios?", ["Un gran pez", "Un cocodrilo", "Un remolino", "Una cueva"], 0],
    ["¿Qué reina valiente salvó a su pueblo ante el rey Asuero?", ["Ester", "Rut", "Débora", "Jezabel"], 0],
    ["¿Quién le dijo a Noemí: «Donde tú vayas, iré yo»?", ["Rut", "Ester", "Sara", "Raquel"], 0],
    ["¿Qué profeta subió al cielo en un carro de fuego?", ["Elías", "Eliseo", "Isaías", "Jeremías"], 0],
    ["¿Qué rey fue famoso por pedirle a Dios sabiduría?", ["Salomón", "Saúl", "David", "Acab"], 0],
    ["¿Qué mujer fue jueza y profetisa de Israel?", ["Débora", "Rebeca", "Ana", "Raquel"], 0],
    ["¿Con cuántos hombres venció Gedeón a los madianitas?", ["300", "12", "1.000", "40"], 0],
  ]),
];
