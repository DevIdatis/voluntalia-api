'use strict';
const bcrypt = require('bcrypt');
const { col, fn, where } = require('sequelize');
const { Activity, Notification, Project, Skill, User, WorkLog, sequelize } = require('../models');

// ! Demo data for development: the accounts share a public password.
// It can run again: it only adds what is missing and never changes existing rows.
const DEMO_PASSWORD = '123456';

const USERS = [
  { key: 'ana', name: 'Ana García', email: 'ana@voluntalia.com', role: 'COORDINATOR', phone: '+34600000001', city: 'Madrid' },
  { key: 'carlos', name: 'Carlos López', email: 'carlos@voluntalia.com', role: 'COORDINATOR', phone: '+34600000002', city: 'Barcelona' },
  { key: 'lucia', name: 'Lucía Fernández', email: 'lucia@mail.com', role: 'VOLUNTEER', phone: '+34600000003', city: 'Sevilla' },
  { key: 'miguel', name: 'Miguel Ruiz', email: 'miguel@mail.com', role: 'VOLUNTEER', phone: '+34600000004', city: 'Valencia' },
  { key: 'sara', name: 'Sara Díaz', email: 'sara@mail.com', role: 'VOLUNTEER', phone: '+34600000005', city: 'Málaga' },
  { key: 'elena', name: 'Elena Martínez', email: 'elena@legal.com', role: 'LEGAL', phone: '+34600000006', city: 'Bilbao' },
];

const SKILLS = [
  { name: 'Frontend', by: 'ana', volunteers: ['lucia'] },
  { name: 'Backend', by: 'ana', volunteers: ['miguel'] },
  { name: 'Microservicios', by: 'carlos', volunteers: ['miguel'] },
  { name: 'Ngrx', by: 'carlos', volunteers: ['lucia', 'sara'] },
];

const PROJECTS = [
  { key: 'familias', name: 'Apoyo a familias', status: 'active', days: -30, manager: 'lucia', volunteers: ['lucia', 'miguel'], description: 'Alimentos y ropa para familias vulnerables.' },
];

// `days`: distance from the day the seeder runs
const ACTIVITIES = [
  { key: 'alimentos', project: 'familias', days: -21, by: 'ana', volunteers: ['lucia', 'miguel'], title: 'Recogida de alimentos', description: 'Campaña de alimentos para familias vulnerables.' },
  { key: 'apoyo', days: -14, by: 'ana', volunteers: ['sara'], title: 'Clases de apoyo escolar', description: 'Refuerzo escolar en matemáticas para niños de primaria.' },
  { key: 'playa', days: -7, by: 'carlos', volunteers: ['lucia', 'miguel', 'sara'], title: 'Jornada de limpieza de playa', description: 'Recogida de residuos en la playa de la Malvarrosa.' },
  { key: 'empleo', days: 7, by: 'carlos', volunteers: ['miguel'], title: 'Taller de empleo', description: 'Capacitación en habilidades digitales para la búsqueda de empleo.' },
  { key: 'charla', days: 14, by: 'ana', volunteers: [], title: 'Charla sobre voluntariado', description: 'Presentación abierta para nuevos voluntarios.' },
  { key: 'proyecto', days: 30, by: 'ana', volunteers: ['lucia'], title: 'Proyecto de VoluntALIA', description: 'Creación de una aplicación web donde se pueda gestionar a todos los voluntarios de IDATIS' },
  { key: 'mayores', days: 21, by: 'carlos', volunteers: ['sara'], title: 'Acompañamiento a mayores', description: 'Visitas y paseos con personas mayores que viven solas.' },
  { key: 'ropa', project: 'familias', days: 45, by: 'ana', volunteers: ['lucia', 'sara'], title: 'Clasificación de ropa donada', description: 'Selección y reparto de la ropa recibida en el almacén.' },
];

// `weeks`: weeks before the current one. Fixed ids so that they are not repeated.
const WORK_LOGS = [
  { id: '00000000-0000-4000-8000-0000000000a1', user: 'lucia', activity: 'alimentos', weeks: 3, hours: 4, status: 'approved', notes: 'Recogida en el supermercado' },
  { id: '00000000-0000-4000-8000-0000000000a2', user: 'miguel', activity: 'alimentos', weeks: 3, hours: 3.5, status: 'approved', notes: 'Reparto a familias' },
  { id: '00000000-0000-4000-8000-0000000000a3', user: 'sara', activity: 'apoyo', weeks: 2, hours: 2.25, status: 'approved', notes: 'Dos clases de matemáticas' },
  { id: '00000000-0000-4000-8000-0000000000a4', user: 'lucia', activity: 'playa', weeks: 1, hours: 5, status: 'pending', notes: 'Jornada completa' },
  { id: '00000000-0000-4000-8000-0000000000a5', user: 'miguel', activity: 'playa', weeks: 1, hours: 12, status: 'rejected', notes: 'Horas por revisar' },
  { id: '00000000-0000-4000-8000-0000000000a6', user: 'sara', activity: null, weeks: 0, hours: 1.5, status: 'pending', notes: 'Preparación de materiales' },
];

const NOTIFICATIONS = [
  { id: '00000000-0000-4000-8000-0000000000b1', from: 'ana', to: 'lucia', is_read: false, message: '¡Gracias por tu ayuda en la recogida de alimentos!' },
  { id: '00000000-0000-4000-8000-0000000000b2', from: 'ana', to: 'miguel', is_read: true, message: 'Recuerda traer guantes para la limpieza de playa.' },
  { id: '00000000-0000-4000-8000-0000000000b3', from: 'carlos', to: 'sara', is_read: false, message: 'Nos vemos a las 9:00 en el punto de encuentro.' },
  { id: '00000000-0000-4000-8000-0000000000b4', from: 'carlos', to: 'ana', is_read: false, message: 'Hay horas pendientes de aprobar de la limpieza de playa.' },
  { id: '00000000-0000-4000-8000-0000000000b5', from: 'ana', to: 'carlos', is_read: true, message: 'He publicado el taller de empleo, ¿lo revisas?' },
];

// * Dates are stored without time: build them from the local calendar day
const dateFromToday = (days) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
};

const mondayWeeksAgo = (weeks) => {
  const daysSinceMonday = (new Date().getDay() + 6) % 7; // Sunday belongs to the week that ends
  return dateFromToday(-daysSinceMonday - 7 * weeks);
};

module.exports = {
  async up() {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Demo data cannot be loaded in production: its passwords are public');
    }

    const password_hash = await bcrypt.hash(DEMO_PASSWORD, 10);

    // * All or nothing: a failure never leaves the data half loaded
    await sequelize.transaction(async (transaction) => {
      const users = {};
      for (const { key, email, ...data } of USERS) {
        [users[key]] = await User.findOrCreate({
          where: { email },
          defaults: { ...data, country: 'España', password_hash },
          transaction,
        });
      }

      for (const { name, by, volunteers } of SKILLS) {
        const existing = await Skill.findOne({ where: where(fn('lower', col('name')), name.toLowerCase()), transaction });
        const skill = existing ?? (await Skill.create({ name, created_by: users[by].id }, { transaction }));
        await skill.addVolunteers(volunteers.map((v) => users[v]), { transaction });
      }

      const projects = {};
      for (const { key, name, days, manager, volunteers, ...data } of PROJECTS) {
        const existing = await Project.findOne({ where: where(fn('lower', col('name')), name.toLowerCase()), transaction });
        projects[key] = existing ?? (await Project.create(
          { ...data, name, start_date: dateFromToday(days), manager_id: users[manager].id, created_by: users.ana.id },
          { transaction }
        ));
        await projects[key].addVolunteers(volunteers.map((v) => users[v]), { transaction });
      }

      const activities = {};
      for (const { key, title, description, days, by, volunteers, project } of ACTIVITIES) {
        [activities[key]] = await Activity.findOrCreate({
          where: { title, created_by: users[by].id },
          defaults: { description, date: dateFromToday(days), project_id: project && projects[project].id },
          transaction,
        });
        await activities[key].addVolunteers(volunteers.map((v) => users[v]), { transaction });
      }

      await WorkLog.bulkCreate(
        WORK_LOGS.map(({ user, activity, weeks, ...data }) => ({
          ...data,
          user_id: users[user].id,
          activity_id: activity && activities[activity].id,
          week_start: mondayWeeksAgo(weeks),
        })),
        { transaction, ignoreDuplicates: true }
      );

      await Notification.bulkCreate(
        NOTIFICATIONS.map(({ from, to, ...data }) => ({ ...data, sender_id: users[from].id, receiver_id: users[to].id })),
        { transaction, ignoreDuplicates: true }
      );
    });
  },

  // ! Deletes only the demo accounts and, in cascade, whatever they created
  async down() {
    const users = await User.findAll({ where: { email: USERS.map(({ email }) => email) }, attributes: ['id'] });
    const ids = users.map(({ id }) => id);
    // * Projects outlive their creator, so they are not deleted in cascade
    await Project.destroy({ where: { created_by: ids } });
    await User.destroy({ where: { id: ids } });
  },
};
