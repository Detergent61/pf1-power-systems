import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { createAbilityModel } from '../scripts/ability.mjs';
import { ABILITY_TYPE } from '../scripts/config.mjs';
import { installGlobals, nativeModule } from './helpers.mjs';

let available = true;
try { await access(new URL('../.references/pf1/module/applications/skill-editor.mjs', import.meta.url)); }
catch { available = false; }

// Exercise Foundry's source/prepared field dispatch with native PF1 preparation and SkillEditor.
// These field collaborators cover serialization only; they are not a Foundry runtime.
function installSerializationFields() {
  class Field { constructor(options = {}) { this.options = options; } toObject(value) { return value; } }
  class ObjectField extends Field {
    toObject(value) { return value == null ? value : structuredClone(value); }
  }
  class ArrayField extends Field {
    constructor(element, options = {}) { super(options); this.element = element; }
    toObject(value) { return value == null ? value : value.map(entry => this.element.toObject(entry)); }
  }
  class SchemaField extends Field {
    constructor(fields) { super(); this.fields = fields; }
    toObject(value) {
      if (value == null) return value;
      return Object.fromEntries(Object.entries(this.fields).map(([key, field]) => [key, field.toObject(value[key])]));
    }
  }
  foundry.data = { fields: { ObjectField, ArrayField, SchemaField,
    StringField: Field, HTMLField: Field, BooleanField: Field, NumberField: Field } };
  foundry.abstract = { TypeDataModel: class {
    constructor(source) { this._source = structuredClone(source); Object.assign(this, structuredClone(source)); }
    static get schema() { return this._schema ??= new SchemaField(this.defineSchema()); }
    toObject(source = true) { return this.constructor.schema.toObject(source ? this._source : this); }
  } };
}

for (const descriptors of [[], ['fire', 'Custom descriptor']]) {
  test(`SkillEditor serializes an actor containing prepared Power descriptors: ${descriptors.length ? 'populated' : 'empty'}`, { skip: !available }, async () => {
    installGlobals();
    installSerializationFields();
    Set.prototype.map ??= function (fn) { return new Set([...this].map(fn)); };
    pf1.config.spellDescriptors = { fire: 'Fire' };
    pf1.config.skills = { acr: 'Acrobatics' };
    const { ItemPF } = await nativeModule('module/documents/item/item-pf.mjs', { ItemBasePF: class {} });
    const Model = createAbilityModel();
    const model = new Model({ descriptors, awakening: '4th' });
    const power = { type: ABILITY_TYPE, system: model,
      toObject(source = true) { return { type: this.type, system: this.system.toObject(source) }; } };
    ItemPF.prototype._prepareTraits.call(power);
    const prepared = model.descriptors;
    assert.ok(prepared.standard instanceof Set);
    assert.deepEqual([...prepared.total], descriptors);
    const actor = { name: 'Test Actor', system: { skills: { acr: { rank: 3, mod: 5 } } }, items: [power],
      toObject(source = true) { return { system: structuredClone(this.system), items: this.items.map(item => item.toObject(source)) }; } };
    globalThis.DocumentSheet = class {
      constructor(document) { this.document = document; }
      async getData() { return { data: this.document.toObject(false) }; }
    };
    globalThis.fromUuid = async () => null;
    const { SkillEditor } = await nativeModule('module/applications/skill-editor.mjs', {});
    const editor = new SkillEditor(actor, 'acr');
    const data = await editor.getData();
    assert.equal(data.skill.name, 'Acrobatics');
    assert.equal(data.skill.rank, 3);
    assert.equal(data.actorData.items[0].system.awakening, '4th');
    assert.deepEqual(data.actorData.items[0].system.descriptors, descriptors, 'Source export keeps the saved descriptor array');
    assert.deepEqual([...data.data.items[0].system.descriptors.total], descriptors, 'Prepared serialization keeps native trait data');
    assert.equal(model.descriptors, prepared, 'Serialization leaves live PF1 traits in place');
    assert.deepEqual([...model.descriptors.total], descriptors);
    assert.deepEqual(model.descriptors.names, descriptors.length ? ['Fire', 'Custom descriptor'] : []);
    data.data.items[0].system.descriptors.base.push('serialization-only');
    assert.deepEqual(model.descriptors.base, descriptors, 'Prepared output is independent of the live item');
    assert.deepEqual(power.toObject().system.descriptors, descriptors, 'Serialization never changes saved data');
  });
}
