# Beauty Date · estado de TestFlight: compilaciones, grupo «Juanra» y testers.
# Añade al grupo las compilaciones válidas que no estén. Lo lanza el workflow «Estado de TestFlight».
require 'spaceship'

token = Spaceship::ConnectAPI::Token.create(key_id: ENV['ASC_KEY_ID'], issuer_id: ENV['ASC_ISSUER_ID'], key: ENV['ASC_KEY_P8'])
Spaceship::ConnectAPI.token = token

app = Spaceship::ConnectAPI::App.find('com.juanradomenech.beautydate') or abort('No encuentro la app')
puts "App: #{app.name} (#{app.id})"

grupo = app.get_beta_groups.find { |g| g.name == 'Juanra' } or abort('No encuentro el grupo «Juanra»')
puts "Grupo: #{grupo.name} interno=#{grupo.is_internal_group} automático=#{grupo.respond_to?(:has_access_to_all_builds) ? grupo.has_access_to_all_builds : '?'}"

en_grupo = Spaceship::ConnectAPI.get_builds(filter: { betaGroups: grupo.id }, limit: 50, includes: 'buildBetaDetail').to_models.map(&:id)
builds = Spaceship::ConnectAPI.get_builds(filter: { app: app.id }, sort: '-uploadedDate', limit: 10, includes: 'buildBetaDetail').to_models
builds.each do |b|
  detalle = b.build_beta_detail
  puts "Compilación #{b.app_version rescue '?'} (#{b.version}): estado=#{b.processing_state} cifrado=#{b.uses_non_exempt_encryption.inspect} " \
       "interno=#{detalle&.internal_build_state} en_grupo=#{en_grupo.include?(b.id)}"
  next unless b.processing_state == 'VALID' && !en_grupo.include?(b.id)
  if b.uses_non_exempt_encryption.nil?
    Spaceship::ConnectAPI.patch_builds(build_id: b.id, attributes: { usesNonExemptEncryption: false })
    puts "  → cumplimiento de cifrado: no usa cifrado propio"
  end
  Spaceship::ConnectAPI.add_beta_groups_to_build(build_id: b.id, beta_group_ids: [grupo.id])
  puts "  → añadida al grupo «Juanra»"
end

testers = Spaceship::ConnectAPI.get_beta_testers(filter: { betaGroups: grupo.id }).to_models
testers.each { |t| puts "Tester: #{t.email} estado=#{t.state rescue '?'}" }
